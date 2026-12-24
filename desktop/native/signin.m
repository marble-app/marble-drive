// The system's sign-in sheet, for Marble for Mac (lib/signin.js).
//
// Your passkey lives in iCloud Keychain, which the app's Chromium can't reach.
// The sheet can: it is Safari's (ASWebAuthenticationSession), the one the
// iPhone app signs in with. Opened from the app's own process, on the window
// you clicked in, it comes up in front of it. It opens no link through macOS,
// so nothing that claims the drive's address (a web app added to the Dock)
// can take the sign-in over, and it catches the marble-drive:// answer itself.
//
//   start(url, scheme, windowHandle) → Promise<string>   the URL it came back on
//   cancel()                                              closes an open sheet
//
// A sheet closed without signing in rejects with an error whose code is
// "cancelled". Built by native/build.sh, as Node-API, for both Mac chips.

#import <AppKit/AppKit.h>
#import <AuthenticationServices/AuthenticationServices.h>
#include <stdlib.h>
#include <string.h>

#define NAPI_VERSION 8
#include <node_api.h>

@interface MarbleSheetAnchor : NSObject <ASWebAuthenticationPresentationContextProviding>
@property(nonatomic, weak) NSWindow *window;
@end

@implementation MarbleSheetAnchor
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
  return self.window ?: NSApp.keyWindow ?: NSApp.mainWindow ?: NSApp.windows.firstObject;
}
@end

typedef struct {
  char *url;      // the answer, or NULL
  char *message;  // what went wrong, or NULL
  bool cancelled;
} Outcome;

static ASWebAuthenticationSession *open_sheet = nil;
static MarbleSheetAnchor *anchor = nil;

static char *copy_string(NSString *text) {
  return text ? strdup(text.UTF8String) : NULL;
}

static char *string_arg(napi_env env, napi_value value) {
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok) return NULL;
  char *text = malloc(length + 1);
  napi_get_value_string_utf8(env, value, text, length + 1, &length);
  return text;
}

static napi_value error_value(napi_env env, const char *code, const char *message) {
  napi_value code_value = NULL, message_value, error;
  if (code) napi_create_string_utf8(env, code, NAPI_AUTO_LENGTH, &code_value);
  napi_create_string_utf8(env, message, NAPI_AUTO_LENGTH, &message_value);
  napi_create_error(env, code_value, message_value, &error);
  return error;
}

// On the JavaScript thread: the sheet's outcome settles the promise.
static void settle(napi_env env, napi_value callback, void *context, void *data) {
  napi_deferred deferred = context;
  Outcome *outcome = data;
  if (env) {
    if (outcome->url) {
      napi_value url;
      napi_create_string_utf8(env, outcome->url, NAPI_AUTO_LENGTH, &url);
      napi_resolve_deferred(env, deferred, url);
    } else if (outcome->cancelled) {
      napi_reject_deferred(env, deferred, error_value(env, "cancelled", "Signing in was cancelled."));
    } else {
      napi_reject_deferred(env, deferred, error_value(env, NULL, outcome->message ? outcome->message : "The sign-in window didn’t open."));
    }
  }
  free(outcome->url);
  free(outcome->message);
  free(outcome);
}

static napi_value start(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value argv[3];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 3) {
    napi_throw_type_error(env, NULL, "start(url, scheme, windowHandle)");
    return NULL;
  }
  char *url_text = string_arg(env, argv[0]);
  char *scheme_text = string_arg(env, argv[1]);
  void *handle = NULL;
  size_t handle_length = 0;
  napi_get_buffer_info(env, argv[2], &handle, &handle_length);
  NSURL *url = url_text ? [NSURL URLWithString:@(url_text)] : nil;
  NSString *scheme = scheme_text ? @(scheme_text) : nil;
  free(url_text);
  free(scheme_text);
  if (!url || !scheme.length) {
    napi_throw_type_error(env, NULL, "start needs a URL and a scheme");
    return NULL;
  }

  // The window the sheet comes up over: Electron's handle is its NSView.
  NSWindow *window = nil;
  if (handle && handle_length >= sizeof(void *)) {
    NSView *view = (__bridge NSView *)(*(void **)handle);
    window = view.window;
  }

  napi_deferred deferred;
  napi_value promise;
  napi_create_promise(env, &deferred, &promise);

  napi_value name;
  napi_create_string_utf8(env, "marble-signin", NAPI_AUTO_LENGTH, &name);
  napi_threadsafe_function done;
  if (napi_create_threadsafe_function(env, NULL, NULL, name, 0, 1, NULL, NULL, deferred, settle, &done) != napi_ok) {
    napi_reject_deferred(env, deferred, error_value(env, NULL, "The sign-in window didn’t open."));
    return promise;
  }

  // One sheet at a time: a new sign-in closes the one before (it answers "cancelled").
  if (open_sheet) [open_sheet cancel];

  __block ASWebAuthenticationSession *sheet = nil;
  sheet = [[ASWebAuthenticationSession alloc] initWithURL:url
                                       callbackURLScheme:scheme
                                       completionHandler:^(NSURL *answer, NSError *error) {
    Outcome *outcome = calloc(1, sizeof(Outcome));
    if (answer) {
      outcome->url = copy_string(answer.absoluteString);
    } else if (error.domain == ASWebAuthenticationSessionErrorDomain && error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin) {
      outcome->cancelled = true;
    } else {
      outcome->message = copy_string(error.localizedDescription);
    }
    if (open_sheet == sheet) open_sheet = nil;
    sheet = nil;
    napi_call_threadsafe_function(done, outcome, napi_tsfn_blocking);
    napi_release_threadsafe_function(done, napi_tsfn_release);
  }];
  if (!anchor) anchor = [MarbleSheetAnchor new];
  anchor.window = window;
  sheet.presentationContextProvider = anchor;
  // A sheet of its own, as the iPhone app's: no cookies shared with Safari.
  sheet.prefersEphemeralWebBrowserSession = YES;
  open_sheet = sheet;
  // The sheet is drawn by Safari, or by your browser where it offers to:
  // since macOS 14 an app comes to the front only when the one in front hands
  // over, so let whichever it is come up over this window.
  if (@available(macOS 14.0, *)) {
    [NSApp yieldActivationToApplicationWithBundleIdentifier:@"com.apple.Safari"];
    NSURL *browser = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:[NSURL URLWithString:@"https://example.com/"]];
    NSString *browserId = browser ? [NSBundle bundleWithURL:browser].bundleIdentifier : nil;
    if (browserId) [NSApp yieldActivationToApplicationWithBundleIdentifier:browserId];
  }
  if (![sheet start]) {
    if (open_sheet == sheet) open_sheet = nil;
    sheet = nil;
    napi_release_threadsafe_function(done, napi_tsfn_release);
    napi_reject_deferred(env, deferred, error_value(env, NULL, "The sign-in window didn’t open."));
  }
  return promise;
}

static napi_value cancel(napi_env env, napi_callback_info info) {
  if (open_sheet) [open_sheet cancel];
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "start", NAPI_AUTO_LENGTH, start, NULL, &fn);
  napi_set_named_property(env, exports, "start", fn);
  napi_create_function(env, "cancel", NAPI_AUTO_LENGTH, cancel, NULL, &fn);
  napi_set_named_property(env, exports, "cancel", fn);
  return exports;
}

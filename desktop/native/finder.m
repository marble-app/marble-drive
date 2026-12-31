// Turns the Finder folder on and off from Marble for Mac (the signing test).
//
// macOS lets only the app an extension is inside add its folders, so this runs
// in Electron's own process.
//
//   finder(action) → Promise<string>   "add", "remove", "list", "check" (look
//   for changes) or "free" (take downloaded files off this Mac)

#import <FileProvider/FileProvider.h>
#include <stdlib.h>
#include <string.h>

#define NAPI_VERSION 8
#include <node_api.h>

typedef struct { char *text; bool failed; } Answer;

static void settle(napi_env env, napi_value callback, void *deferred, void *data) {
  Answer *answer = data;
  if (env) {
    napi_value text, error;
    napi_create_string_utf8(env, answer->text, NAPI_AUTO_LENGTH, &text);
    if (answer->failed) {
      napi_create_error(env, NULL, text, &error);
      napi_reject_deferred(env, deferred, error);
    } else {
      napi_resolve_deferred(env, deferred, text);
    }
  }
  free(answer->text);
  free(answer);
}

static napi_value finder(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value argv[1], promise, name;
  char action[16] = "";
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 1 || napi_get_value_string_utf8(env, argv[0], action, sizeof action, &length) != napi_ok ||
      (strcmp(action, "add") && strcmp(action, "remove") && strcmp(action, "list") &&
       strcmp(action, "check") && strcmp(action, "free"))) {
    napi_throw_type_error(env, NULL, "finder(\"add\" | \"remove\" | \"list\" | \"check\" | \"free\")");
    return NULL;
  }
  napi_deferred deferred;
  napi_create_promise(env, &deferred, &promise);
  napi_create_string_utf8(env, "marble-finder", NAPI_AUTO_LENGTH, &name);
  napi_threadsafe_function done;
  if (napi_create_threadsafe_function(env, NULL, NULL, name, 0, 1, NULL, NULL, deferred, settle, &done) != napi_ok) {
    napi_throw_error(env, NULL, "Finder could not be asked.");
    return NULL;
  }
  void (^say)(NSString *, NSError *) = ^(NSString *text, NSError *error) {
    Answer *answer = calloc(1, sizeof(Answer));
    answer->failed = error != nil;
    answer->text = strdup((error ? error.description : text).UTF8String);
    napi_call_threadsafe_function(done, answer, napi_tsfn_blocking);
    napi_release_threadsafe_function(done, napi_tsfn_release);
  };
  NSFileProviderDomain *domain = [[NSFileProviderDomain alloc] initWithIdentifier:@"marble-signing-test" displayName:@"Signing test"];
  if (!strcmp(action, "add")) {
    [NSFileProviderManager addDomain:domain completionHandler:^(NSError *error) { say(@"added", error); }];
  } else if (!strcmp(action, "remove")) {
    [NSFileProviderManager removeDomain:domain completionHandler:^(NSError *error) { say(@"removed", error); }];
  } else if (!strcmp(action, "check")) {
    [[NSFileProviderManager managerForDomain:domain] signalEnumeratorForContainerItemIdentifier:NSFileProviderWorkingSetContainerItemIdentifier
                                                                              completionHandler:^(NSError *error) { say(@"checking", error); }];
  } else if (!strcmp(action, "free")) {
    NSArray<NSString *> *files = @[ @"hello", @"inside", @"picture", @"big" ];
    NSMutableArray *lines = [NSMutableArray array];
    dispatch_group_t group = dispatch_group_create();
    for (NSString *file in files) {
      dispatch_group_enter(group);
      [[NSFileProviderManager managerForDomain:domain] evictItemWithIdentifier:file completionHandler:^(NSError *error) {
        @synchronized(lines) { [lines addObject:[NSString stringWithFormat:@"%@ %@", file, error ? error.localizedDescription : @"freed"]]; }
        dispatch_group_leave(group);
      }];
    }
    dispatch_group_notify(group, dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0), ^{ say([lines componentsJoinedByString:@", "], nil); });
  } else {
    [NSFileProviderManager getDomainsWithCompletionHandler:^(NSArray<NSFileProviderDomain *> *domains, NSError *error) {
      NSMutableArray *lines = [NSMutableArray array];
      for (NSFileProviderDomain *d in domains) [lines addObject:[NSString stringWithFormat:@"%@ enabled=%d", d.identifier, d.userEnabled]];
      say(lines.count ? [lines componentsJoinedByString:@", "] : @"none", error);
    }];
  }
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "finder", NAPI_AUTO_LENGTH, finder, NULL, &fn);
  napi_set_named_property(env, exports, "finder", fn);
  return exports;
}

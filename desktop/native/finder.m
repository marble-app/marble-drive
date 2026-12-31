// Marble Drive in Finder, from Marble's side (lib/finder.js). macOS lets only
// the app an extension is inside add its folder, so this runs in Electron's
// own process.
//
//   finder(action, domain, …) → Promise<string>
//     list                      [{"id", "enabled"}] as JSON
//     add      id, name         the folder, in Finder's sidebar
//     remove   id               away; the path of files kept, or ""
//     where    id               its path on this Mac
//     check    id               macOS asks the extension what changed
//     connect  id, origin, key  hands the extension the drive and its key
//     forget   id               the extension drops both, and its index
//     identify path             {"domain", "id"} of a file in the folder, or ""
//
// Built by native/build.sh, as Node-API, for both Mac chips.

#import <FileProvider/FileProvider.h>
#include <stdlib.h>
#include <string.h>

#define NAPI_VERSION 8
#include <node_api.h>

// The extension's end is in finder/Extension.swift.
@protocol MarbleFinderHello
- (void)connectTo:(NSString *)origin key:(NSString *)key reply:(void (^)(NSString *_Nullable))reply;
- (void)forgetWithReply:(void (^)(NSString *_Nullable))reply;
@end

typedef struct { char *text; bool failed; } Answer;
typedef void (^Say)(NSString *text, NSError *error);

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

static NSString *json(id value) {
  NSData *data = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
  return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
}

/** Opens the line to the extension, says one thing on it and closes it. */
static void hello(NSFileProviderManager *manager, Say say, void (^ask)(id<MarbleFinderHello> extension, void (^reply)(NSString *))) {
  [manager getServiceWithName:@"app.marbledrive.finder.hello" itemIdentifier:NSFileProviderRootContainerItemIdentifier
            completionHandler:^(NSFileProviderService *service, NSError *error) {
    if (!service) return say(nil, error ?: [NSError errorWithDomain:NSCocoaErrorDomain code:4 userInfo:nil]);
    [service getFileProviderConnectionWithCompletionHandler:^(NSXPCConnection *connection, NSError *failed) {
      if (!connection) return say(nil, failed ?: [NSError errorWithDomain:NSCocoaErrorDomain code:4 userInfo:nil]);
      connection.remoteObjectInterface = [NSXPCInterface interfaceWithProtocol:@protocol(MarbleFinderHello)];
      [connection resume];
      id proxy = [connection remoteObjectProxyWithErrorHandler:^(NSError *lost) { say(nil, lost); }];
      ask(proxy, ^(NSString *problem) {
        say(problem ?: @"", nil);
        [connection invalidate];
      });
    }];
  }];
}

static void act(NSString *action, NSArray<NSString *> *args, Say say) {
  if ([action isEqual:@"list"]) {
    [NSFileProviderManager getDomainsWithCompletionHandler:^(NSArray<NSFileProviderDomain *> *domains, NSError *error) {
      NSMutableArray *out = [NSMutableArray array];
      for (NSFileProviderDomain *d in domains) [out addObject:@{ @"id" : d.identifier, @"enabled" : @(d.userEnabled) }];
      say(json(out), error);
    }];
    return;
  }
  if (!args.count) return say(nil, [NSError errorWithDomain:NSCocoaErrorDomain code:4 userInfo:nil]);
  if ([action isEqual:@"identify"]) {
    [NSFileProviderManager getIdentifierForUserVisibleFileAtURL:[NSURL fileURLWithPath:args[0]]
                                              completionHandler:^(NSFileProviderItemIdentifier item, NSFileProviderDomainIdentifier domain, NSError *error) {
      say(item && domain ? json(@{ @"domain" : domain, @"id" : item }) : @"", nil);   // a file from anywhere else is no error
    }];
    return;
  }
  NSFileProviderDomain *domain = [[NSFileProviderDomain alloc] initWithIdentifier:args[0] displayName:args.count > 1 ? args[1] : @"Drive"];
  if ([action isEqual:@"add"]) {
    [NSFileProviderManager addDomain:domain completionHandler:^(NSError *error) { say(@"", error); }];
    return;
  }
  if ([action isEqual:@"remove"]) {
    // Anything somebody put in the folder never reached the drive: it is kept.
    [NSFileProviderManager removeDomain:domain mode:NSFileProviderDomainRemovalModePreserveDirtyUserData
                      completionHandler:^(NSURL *kept, NSError *error) { say(kept.path ?: @"", error); }];
    return;
  }
  NSFileProviderManager *manager = [NSFileProviderManager managerForDomain:domain];
  if (!manager) return say(nil, [NSError errorWithDomain:NSCocoaErrorDomain code:4 userInfo:nil]);
  if ([action isEqual:@"where"]) {
    [manager getUserVisibleURLForItemIdentifier:NSFileProviderRootContainerItemIdentifier
                              completionHandler:^(NSURL *url, NSError *error) { say(url.path ?: @"", error); }];
  } else if ([action isEqual:@"check"]) {
    [manager signalEnumeratorForContainerItemIdentifier:NSFileProviderWorkingSetContainerItemIdentifier
                                      completionHandler:^(NSError *error) { say(@"", error); }];
  } else if ([action isEqual:@"connect"] && args.count == 3) {
    hello(manager, say, ^(id<MarbleFinderHello> extension, void (^reply)(NSString *)) { [extension connectTo:args[1] key:args[2] reply:reply]; });
  } else if ([action isEqual:@"forget"]) {
    hello(manager, say, ^(id<MarbleFinderHello> extension, void (^reply)(NSString *)) { [extension forgetWithReply:reply]; });
  } else {
    say(nil, [NSError errorWithDomain:NSCocoaErrorDomain code:4 userInfo:@{ NSLocalizedDescriptionKey : @"finder: no such action" }]);
  }
}

static NSString *string_arg(napi_env env, napi_value value) {
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok) return nil;
  char *text = malloc(length + 1);
  napi_get_value_string_utf8(env, value, text, length + 1, &length);
  NSString *out = [[NSString alloc] initWithBytes:text length:length encoding:NSUTF8StringEncoding];
  free(text);
  return out;
}

static napi_value finder(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value argv[5], promise, name;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  NSMutableArray<NSString *> *args = [NSMutableArray array];
  for (size_t i = 0; i < argc && i < 5; i++) {
    NSString *arg = string_arg(env, argv[i]);
    if (!arg) {
      napi_throw_type_error(env, NULL, "finder takes strings");
      return NULL;
    }
    [args addObject:arg];
  }
  if (!args.count) {
    napi_throw_type_error(env, NULL, "finder needs an action");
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
  // Waiting on macOS never keeps Marble from quitting.
  napi_unref_threadsafe_function(env, done);
  // A line that breaks after it answered would answer twice; only the first counts.
  NSObject *once = [NSObject new];
  __block BOOL said = NO;
  Say say = ^(NSString *text, NSError *error) {
    @synchronized(once) {
      if (said) return;
      said = YES;
    }
    Answer *answer = calloc(1, sizeof(Answer));
    answer->failed = error != nil;
    answer->text = strdup((error ? [NSString stringWithFormat:@"%@ (%@ %ld)", error.localizedDescription, error.domain, (long)error.code] : text ?: @"").UTF8String);
    napi_call_threadsafe_function(done, answer, napi_tsfn_blocking);
    napi_release_threadsafe_function(done, napi_tsfn_release);
  };
  NSString *action = args[0];
  [args removeObjectAtIndex:0];
  // Some of these calls wait on macOS before they return (managerForDomain:
  // does), and on this thread that would stop the whole app.
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ act(action, args, say); });
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "finder", NAPI_AUTO_LENGTH, finder, NULL, &fn);
  napi_set_named_property(env, exports, "finder", fn);
  return exports;
}

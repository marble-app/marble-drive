// Stands in for the Mac app while signing is tried: turns the Finder folder on
// and off from the bundle the extension is in.  probe add | list | remove
import FileProvider
import Foundation

let id = NSFileProviderDomainIdentifier("marble-signing-test")
let domain = NSFileProviderDomain(identifier: id, displayName: "Signing test")
func finish(_ what: String) -> (Error?) -> Void {
  { error in
    if let e = error as NSError? { print("\(what): FAILED \(e.domain) \(e.code) \(e.localizedDescription) \(e.userInfo)"); exit(1) }
    print("\(what): ok"); exit(0)
  }
}
switch CommandLine.arguments.dropFirst().first {
case "add": NSFileProviderManager.add(domain, completionHandler: finish("add"))
case "remove": NSFileProviderManager.remove(domain, completionHandler: finish("remove"))
case "list":
  NSFileProviderManager.getDomainsWithCompletionHandler { domains, error in
    print(domains.map { "\($0.identifier.rawValue) enabled=\($0.userEnabled)" }, error.map { "\($0)" } ?? "")
    exit(0)
  }
case "where":
  NSFileProviderManager(for: domain)?.getUserVisibleURL(for: .rootContainer) { url, error in
    print(url?.path ?? "none", error.map { "\($0)" } ?? ""); exit(0)
  }
default: print("probe add | list | where | remove"); exit(2)
}
dispatchMain()

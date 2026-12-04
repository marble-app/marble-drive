// Runs parity.js in JavaScriptCore, the engine Marble for Mac carries, through
// JSContext, the API the app uses. One JSON line per seed, the same lines
// parity-node.mjs prints in Node.
//
//   xcrun swift tools/mac-engine/parity.swift <marble-sync.js> <parity.js> <seeds>

import Foundation
import JavaScriptCore

let args = CommandLine.arguments
guard args.count >= 4, let seeds = Int(args[3]) else {
    FileHandle.standardError.write("usage: parity.swift <marble-sync.js> <parity.js> <seeds>\n".data(using: .utf8)!)
    exit(2)
}

let context = JSContext()!
var failure: String?
context.exceptionHandler = { _, exception in
    failure = exception?.toString() ?? "an exception with no message"
}

for file in [args[1], args[2]] {
    let source = try String(contentsOfFile: file, encoding: .utf8)
    context.evaluateScript(source, withSourceURL: URL(fileURLWithPath: file))
    if let failure {
        FileHandle.standardError.write("\(file): \(failure)\n".data(using: .utf8)!)
        exit(1)
    }
}

let run = context.objectForKeyedSubscript("marbleParity")!
for seed in 1...seeds {
    let line = run.call(withArguments: [seed])
    if let failure {
        FileHandle.standardError.write("seed \(seed): \(failure)\n".data(using: .utf8)!)
        exit(1)
    }
    print(line?.toString() ?? "null")
}

import Foundation
import Security
import CryptoKit
let item:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"garmin-workout-mcp",kSecAttrAccount as String:"mac-worker-v1"]
func fetch() -> Data? {
 var q=item
 q[kSecReturnData as String]=true
 var value:CFTypeRef?
 guard SecItemCopyMatching(q as CFDictionary,&value)==errSecSuccess else{return nil}
 return value as? Data
}
func hex(_ d:Data) -> String{d.map{String(format:"%02x",$0)}.joined()}
let setup=CommandLine.arguments.last=="provision"
if setup && SecItemCopyMatching(item as CFDictionary,nil)==errSecItemNotFound {
 var data=Data(count:32)
 guard data.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault,32,$0.baseAddress!) })==errSecSuccess else{exit(1)}
 var add=item
 add[kSecValueData as String]=data
 guard SecItemAdd(add as CFDictionary,nil)==errSecSuccess else{exit(1)}
}
guard let key=fetch(),key.count==32 else{exit(2)}
let child=Process()
let pipe=Pipe()
child.standardInput=pipe
let token=Data(hex(key).utf8)
if setup{
 child.executableURL=URL(fileURLWithPath:"/usr/bin/ssh")
 child.arguments=["-o","StrictHostKeyChecking=yes","-o","BatchMode=yes","hostinger","set -eu; umask 077; cd ~/.garmin-workout-mcp; cat >worker.next; test $(wc -c <worker.next) -eq 64; mv worker.next worker.sha256"]
}else{
 let bin=URL(fileURLWithPath:CommandLine.arguments[0]).resolvingSymlinksInPath().deletingLastPathComponent()
 let project=bin.deletingLastPathComponent()
 let node=bin.appendingPathComponent("node")
 guard bin.lastPathComponent==".private",FileManager.default.isExecutableFile(atPath:node.path) else{exit(3)}
 child.currentDirectoryURL=project
 child.environment=["HOME":FileManager.default.homeDirectoryForCurrentUser.path,"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","TMPDIR":NSTemporaryDirectory()]
 child.executableURL=node.resolvingSymlinksInPath()
 switch CommandLine.arguments.last {
 case "supervised-apply","supervised-send":
  let op = CommandLine.arguments.last == "supervised-apply" ? "apply" : "send"
  child.arguments=[project.appendingPathComponent("scripts/supervised.mjs").path,"worker",op]
 default:
  child.arguments=[project.appendingPathComponent("scripts/connect.mjs").path]
 }
}
try child.run()
pipe.fileHandleForWriting.write(setup ? Data(hex(Data(SHA256.hash(data:token))).utf8):token)
pipe.fileHandleForWriting.closeFile()
child.waitUntilExit()
exit(child.terminationStatus)

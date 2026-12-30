import AppKit
import Security
import Foundation

let service = "garmin-workout-mcp"
let account = "garmin-personal"
let base: [String:Any] = [kSecClass as String:kSecClassGenericPassword, kSecAttrAccount as String:account, kSecAttrService as String:service]
func readKey() -> Data? {
    var q=base
    q[kSecReturnData as String]=true
    var o:CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary,&o)==errSecSuccess else{return nil}
    return o as? Data
}
func notify(_ message:String){
    let a=NSAlert()
    a.messageText=message
    a.runModal()
}
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
app.activate(ignoringOtherApps:true)
if SecItemCopyMatching(base as CFDictionary,nil) != errSecItemNotFound {
    notify("Keychain je već popunjen ili nedostupan. Nema izmjena.")
    exit(1)
}
let a=NSAlert()
a.messageText="Garmin Personal API → Keychain"
a.informativeText="Otvori jednokratni link privatno. Ovdje unesi samo ključ, bez linka. Spremam ga u garmin-workout-mcp / garmin-personal. Zadrži izvornik do potvrde."
let field=NSSecureTextField(frame:NSRect(x:0,y:0,width:380,height:28))
field.placeholderString="Garmin Personal API key"
let menu=NSMenu()
let item=NSMenuItem()
menu.addItem(item)
let edit=NSMenu(title:"Edit")
edit.addItem(withTitle:"Paste",action:#selector(NSText.paste(_:)),keyEquivalent:"v")
item.submenu=edit
app.mainMenu=menu
a.accessoryView=field
a.window.initialFirstResponder=field
a.addButton(withTitle:"Spremi")
a.addButton(withTitle:"Odustani")
while a.runModal() == .alertFirstButtonReturn {
    let v=field.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
    guard v.count >= 16 && v.count < 8192 && !v.contains("://") && v.utf8.allSatisfy({$0>32 && $0<127}) else {notify("Provjeri unos. Potreban je sam ključ.");continue}
    let data=Data(v.utf8)
    var add=base
    add[kSecValueData as String]=data
    let result=SecItemAdd(add as CFDictionary,nil)
    if (result==errSecSuccess || result==errSecDuplicateItem) && readKey()==data {
        field.stringValue=""
        notify("Ključ je spremljen i provjeren u Keychainu. Možeš očistiti međuspremnik.")
        exit(0)
    }
    notify("Spremanje nije potvrđeno. Zadrži izvorni ključ i provjeri Keychain prije ponovnog pokušaja.")
}
exit(1)

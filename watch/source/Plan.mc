import Toybox.Application;
import Toybox.Communications;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.PersistedContent;
import Toybox.System;
import Toybox.WatchUi;

class PlanApp extends Application.AppBase {
    function initialize() { AppBase.initialize(); }
    function getInitialView() {
        var page = new PlanPage();
        return [page, new PlanKeys(page)];
    }
}

class PlanKeys extends WatchUi.BehaviorDelegate {
    private var page;
    function initialize(p) { BehaviorDelegate.initialize(); page = p; }
    function onSelect() { page.select(); return true; }
    function onNextPage() { page.move(1); return true; }
    function onPreviousPage() { page.move(-1); return true; }
}

class PlanPage extends WatchUi.View {
    var heading = "Moj trening";
    var middle = "Provjeri plan";
    var action = "START";
    var busy = false;
    var index = -1;
    function move(delta) {
        if (busy) { return; }
        if (index < 0) {
            if (delta > 0) { refresh(); return; }
            if (plan == null || !plan.hasKey("guide")) { return; }
            index = 0;
        } else {
            index = (index + delta + plan["sets"]) % plan["sets"];
        }
        WatchUi.requestUpdate();
    }
    function drawGuide(dc,x,y) {
        var offset = index;
        var blocks = plan["guide"] as Array<Array>;
        for (var i=0; i<blocks.size(); i+=1) {
            var sets=blocks[i][1] as Array<Array>;
            if (offset >= sets.size()) { offset -= sets.size(); continue; }
            var row=sets[offset];
            var load=row[1] == null ? "" : "  "+(row[1]/10.0).format("%.1f")+" kg";
            var font=Graphics.FONT_XTINY;
            dc.drawText(x,y-103,font,(index+1)+" / "+plan["sets"],Graphics.TEXT_JUSTIFY_CENTER);
            var label=blocks[i][0] as String;
            var top=y-74;
            while (label.length()>0 && top<y-8) {
                var cut=label.length();
                while (cut>1 && dc.getTextWidthInPixels(label.substring(0,cut),font)>x*1.65) { cut-=1; }
                dc.drawText(x,top,font,label.substring(0,cut),Graphics.TEXT_JUSTIFY_CENTER);
                top+=22;
                label=label.substring(cut,label.length());
            }
            dc.setColor(0x55FFAA,Graphics.COLOR_BLACK);
            dc.drawText(x,y-3,Graphics.FONT_SMALL,row[0]+"x"+load,Graphics.TEXT_JUSTIFY_CENTER);
            dc.setColor(Graphics.COLOR_WHITE,Graphics.COLOR_BLACK);
            dc.drawText(x,y+33,font,"Odmor "+row[2]+" s",Graphics.TEXT_JUSTIFY_CENTER);
            dc.drawText(x,y+64,font,"START natrag",Graphics.TEXT_JUSTIFY_CENTER);
            return;
        }
    }
    var plan as Dictionary or Null = null;
    var installed as PersistedContent.Workout or Null = null;

    function initialize() { View.initialize(); }
    function showText(a,b,c) {
        heading=a; middle=b; action=c;
        WatchUi.requestUpdate();
    }
    function onUpdate(dc) {
        var x = dc.getWidth()/2;
        var y = dc.getHeight()/2;
        dc.setColor(Graphics.COLOR_WHITE,Graphics.COLOR_BLACK);
        dc.clear();
        if (index>=0) { drawGuide(dc,x,y); return; }
        dc.drawText(x,y-69,Graphics.FONT_SMALL,heading,Graphics.TEXT_JUSTIFY_CENTER);
        dc.setColor(0x55FFAA,Graphics.COLOR_BLACK);
        dc.drawText(x,y-24,Graphics.FONT_MEDIUM,middle,Graphics.TEXT_JUSTIFY_CENTER);
        dc.setColor(Graphics.COLOR_WHITE,Graphics.COLOR_BLACK);
        dc.drawText(x,y+30,Graphics.FONT_XTINY,action,Graphics.TEXT_JUSTIFY_CENTER);
        if (plan!=null && plan.hasKey("guide") && !busy) {
            dc.drawText(x,y+60,Graphics.FONT_XTINY,"UP serije",Graphics.TEXT_JUSTIFY_CENTER);
        }
    }
    function select() {
        if (index>=0) { index=-1; WatchUi.requestUpdate(); return; }
        if (busy) { return; }
        if (installed != null) {
            System.exitTo(installed.toIntent());
        } else if (plan != null) {
            if (findLocal()) { return; }
            var key = "attempt"+plan["slot"];
            var prior = Application.Storage.getValue(key);
            if (prior != null) {
                var oldName = "GM"+plan["slot"]+" v"+prior;
                var records = PersistedContent.getAppWorkouts();
                var row = records.next();
                var found = 0;
                while (row != null) {
                    if (row instanceof PersistedContent.Workout && row.getName().equals(oldName)) {
                        found += 1;
                    }
                    row=records.next();
                }
                if (found != 1 || prior == plan["revision"]) {
                    showText("Provjeri sat",oldName,"Bez ponavljanja");
                    return;
                }
            }
            Application.Storage.setValue(key,plan["revision"]);
            request("/watch/fit/"+plan["slot"]+"/"+plan["revision"],false,true);
        } else { refresh(); }
    }
    function refresh() {
        if (busy) { return; }
        plan = null; installed = null;
        var pair = Application.Storage.getValue("access") == null;
        request(pair ? "/watch/pair" : "/watch/latest",pair,false);
    }
    function request(path,pair,fit) {
        busy=true;
        showText("Moj trening",fit ? "Preuzimam" : "Spajam se","Pričekaj");
        var headers = {};
        if (!pair) { headers["Authorization"]="Bearer "+Application.Storage.getValue("access"); }
        var opts = {
            :method => pair ? Communications.HTTP_REQUEST_METHOD_POST : Communications.HTTP_REQUEST_METHOD_GET,
            :headers => headers,
            :responseType => fit ? Communications.HTTP_RESPONSE_CONTENT_TYPE_FIT : Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };
        Communications.makeWebRequest(SERVER+path,null,opts,method(:received));
    }
    function findLocal() {
        var items=PersistedContent.getAppWorkouts();
        var item=items.next();
        var match = null as PersistedContent.Workout or Null;
        while (item!=null) {
            if (item instanceof PersistedContent.Workout && item.getName().equals(plan["name"])) {
                if (match!=null) { showText("Više kopija",plan["name"],"Provjeri sat"); return true; }
                match=item;
            }
            item=items.next();
        }
        if (match==null) { return false; }
        var key="attempt"+plan["slot"];
        if (Application.Storage.getValue(key)==plan["revision"]) { Application.Storage.deleteValue(key); }
        installed=match;
        showText("Na satu",plan["name"],"START otvori");
        return true;
    }
    function received(code as Number, data as Communications.ContentType or Null) as Void {
        busy=false;
        if (plan!=null) {
            if (!findLocal()) { showText("Neprovjereno",plan["name"],"Provjeri na satu"); }
            return;
        }
        if (code==401) {
            var id=Application.Storage.getValue("pairId");
            if (id!=null && Toybox.Time.now().value()<Application.Storage.getValue("until")) {
                showText("Uparivanje",id,"START provjeri");
            } else {
                Application.Storage.deleteValue("access");
                showText("Pristup istekao","Upari sat","START");
            }
        } else if (code!=200 || !(data instanceof Dictionary)) {
            showText("Nema veze","Greška "+code,"START provjeri");
        } else if (data.hasKey("token") && data.hasKey("id")) {
            Application.Storage.setValue("pairId",data["id"]);
            Application.Storage.setValue("until",Toybox.Time.now().value()+300);
            Application.Storage.setValue("access",data["token"]);
            showText("Upari za 5 min",data["id"],"START provjeri");
        } else if (data.hasKey("status") && data["status"].equals("ready")) {
            plan=data;
            Application.Storage.deleteValue("pairId");
            if (!findLocal()) {
                var prior = Application.Storage.getValue("attempt"+plan["slot"]);
                if (prior==plan["revision"]) { showText("Neprovjereno",plan["name"],"Provjeri na satu"); }
                else { showText("Serije: "+data["sets"],plan["name"],"START preuzmi"); }
            }
        } else { showText("Moj trening","Nema plana","START osvježi"); }
    }
}

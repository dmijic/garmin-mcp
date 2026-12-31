# Garmin Workout u svakodnevnoj upotrebi

**Garmin Workout** je dodatak u ChatGPT-u. **Moj trening** je privatna Connect IQ aplikacija na satu. ChatGPT priprema plan, sat ga preuzima na tvoj zahtjev, a Garmin vodi i bilježi aktivnost.

Ako već imaš povezan račun, otvori novi chat i priloži [upute za ChatGPT](CHATGPT.md). Za novu instalaciju počni s [vodičem za postavljanje](SETUP.md).

## Prvi pokus bez spremanja

> Pozovi Garmin Workout i prikaži popis mojih privatnih planova. Koji je trenutačno aktivan? Ništa nemoj mijenjati.

Za postojeći plan upotrijebi broj iz tog popisa. U primjerima koristimo izmišljeni plan 1.

> Prikaži plan 1 po vježbama i serijama. U zadnjoj seriji pregiba dodaj jedno ponavljanje. Sve ostalo ostavi jednako. Prikaži samo pregled razlike, bez spremanja.

Ponovno učitaj plan. Broj verzije i sve serije trebaju biti isti kao prije. Ako nemaš plan, prijeđi na sljedeći primjer.

## Kreiranje, izmjena i vraćanje plana

**Novi plan**

> Pronađi slobodno mjesto i pokaži prijedlog privatnog plana. Želim Dumbbell Biceps Curl, dvije serije po 10 ponavljanja s 5 kg i 60 sekundi odmora između. Prije spremanja pitaj za potvrdu.

**Promjena prema feedbacku**

> U planu 1 pregib je bio prelagan. Zamijeni ga vježbom Dumbbell Hammer Curl. Želim tri serije po osam ponavljanja sa 6 kg i minutu odmora između serija. Sačuvaj redoslijed i sve ostale vježbe. Pokaži razlike.

**Potvrda**

> Potvrđujem prikazane izmjene samo u planu 1. Spremi taj pregled, ponovno pročitaj plan i reci mi koji naziv trebam vidjeti na satu.

Pregled vrijedi tri minute. Ako istekne, zatraži novi. Svako spremanje čini tu reviziju aktivnom za sat. Postojeći predlošci u Garmin Connectu ostaju nepromijenjeni.

**Vraćanje starije verzije**

> Usporedi verziju 1 plana 1 s aktualnom. Pripremi povratak na sadržaj verzije 1 kao novu reviziju i pričekaj potvrdu.

Dosadašnje revizije ostaju u povijesti. Za prijelaz na drugi spremljeni plan zatraži pregled s njegovim postojećim sadržajem. Nakon potvrde dobiva novu reviziju.

## Na satu

1. Poveži sat s mobitelom. Za preuzimanje su potrebni mrežna veza i aktivno uparivanje. Mac može biti ugašen.
2. Na brojčaniku pritisni **START**, odaberi **Moj trening** i pritisni **START** za dohvat. Ako je aplikacija već otvorena, na glavnom zaslonu pritisni **DOWN** za osvježavanje.
3. Usporedi broj i verziju s onima iz chata. Ako se razlikuju, prvo provjeri koji je plan zadnji spremljen.
4. Za pregled pritisni **UP**. Listaj tipkama **UP** i **DOWN**. **START** te iz prikaza serije vraća na glavni zaslon.
5. Na ponudi **START preuzmi** pritisni **START** jednom. Kad vidiš **Na satu**, aplikacija je našla jednu lokalnu kopiju s tim nazivom.
6. Za izravno otvaranje odaberi **START otvori**. Kad Garmin ponudi početak vježbanja, potvrdi ga tek kad želiš početi. Sam pregled ne pokreće mjerač vremena.
7. Za kasniji početak odaberi **START → Vježbe snage**, drži **MENU** i potraži **Trening → Vježbanje**. Odaberi točnu verziju, zatim **Započni vježbanje** i **START** za mjerač. Nazivi se mogu razlikovati ovisno o jeziku sata. [Garminove upute za fēnix 6 Pro](https://www8.garmin.com/manuals/webhelp/fenix66s6xpro/HR-HR/GUID-3AA7B50B-EBE5-4A29-A15A-316849BA9BDB.html)
8. Na kraju spremi aktivnost i sinkroniziraj je s Garmin Connectom. U chatu zatraži očitanje tek kad se pojavi novi zapis.

## Analiza nakon sinkronizacije

- „Prikaži posljednji trening snage po vježbama i serijama. Odvoji planirano od zabilježenoga i istakni nepoznate težine.”
- „Danas sam na satu odabrao plan 1, verziju 2. Usporedi ga s današnjim završenim treningom. Ako ih je više, prvo mi pokaži vremena.”
- „Kako se ista vježba mijenjala tijekom 90 dana? Provjeri sve stranice i prikaži rekorde samo unutar tog razdoblja.”
- „Usporedi broj treninga i trajanje zadnjih 14 dana s prethodnih 14.”
- „Koliko sam danas napravio koraka, koliki je cilj i kada se Garmin posljednji put sinkronizirao?”
- „Usporedi noćašnji san s prosjekom sedam noći. Za Body Battery odvoji jutarnju od posljednje dostupne vrijednosti.”
- „Sastavi jutarnji pregled sna, HRV-a i jučerašnje aktivnosti. Navedi starost podataka.”
- „Trebam li sada podsjetnik za razgibavanje? Koristi hourly i reci ima li dovoljno podataka o kretanju.”
- „Prikaži večernji pregled i pitaj me za feedback ako je danas zabilježen trening.”

Za zabilježenu aktivnost služi `get_strength_workout`, za privatni plan `get_strength_plan`. Stari `get_workout` prikazuje samo izolirani testni predložak. `get_daily_coaching_context` daje podatke na zahtjev. Raspored za Dot postavlja se zasebno. Nedostatak mjerenja nije dokaz da miruješ.

## Ako zapne

| Što vidiš | Što učiniti |
|---|---|
| U chatu nema alata za planove | U postavkama postojećeg dodatka odaberi **Osvježi alate**. Ako se zatraži privola, provjeri obuhvaća li privatne planove |
| `write=false` ili `worker_offline` | Uobičajeno za ovaj način rada. Provjeri zasebno možeš li otvoriti privatne planove |
| „Upari za 5 min” ili „Pristup istekao” | Potrebno je [uparivanje](CONNECT_IQ.md) preko vlasničkog pristupa. Vrijedi 30 dana. ChatGPT privola obnavlja se zasebno |
| „Nema plana” | Provjeri je li pregled spremljen i koji je plan aktivan |
| „Nema veze” | Provjeri mrežu, Bluetooth i Garmin Connect na mobitelu. Zatim osvježi glavni zaslon |
| „Neprovjereno” ili „Provjeri sat” | Prvo pogledaj popis treninga na satu i osvježi s DOWN. Ne ponavljaj preuzimanje naslijepo |
| „Više kopija” | Provjeri naziv i reviziju. Ne pokreći nasumičnu kopiju i ništa ne briši automatski |
| Nakon treninga nema novog zapisa | Provjeri spremanje i sinkronizaciju, vrijeme posljednjeg očitanja i moguće kašnjenje predmemorije |

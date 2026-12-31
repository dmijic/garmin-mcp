# Garmin Workout u ChatGPT-u

Odaberi povezani privatni dodatak Garmin Workout. Za čitanje Mac može biti ugašen. Sinkronizacija sata i Garmin Connecta određuje koliko su podaci svježi. Ako nedostaju novi alati, u postavkama postojećeg dodatka odaberi **Osvježi alate**.

## Upiti za svakodnevnu upotrebu

1. Koliko sam danas napravio koraka, koliki je cilj i kada se Garmin posljednji put sinkronizirao?
2. Kako sam spavao prošlu noć? Usporedi s prosjekom sedam noći i navedi koliko noći ima podatke.
3. Kakav mi je danas Body Battery? Odvoji jutarnju vrijednost od zadnjeg dostupnog uzorka.
4. Prikaži sve moje treninge snage posljednjih 30 dana. Prođi sve stranice i označi nedostupne zapise.
5. Prikaži posljednji trening snage po vježbama, serijama, ponavljanjima i kilogramima. Odvoji plan od izvedbe i pokaži nepoznate serije.
6. Odaberi vježbu s istim identifikatorom na više treninga. Kako se mijenjao volumen u posljednjih 90 dana? Provjeri sve stranice.
7. Trebam li sada podsjetnik za razgibavanje? Upotrijebi hourly i objasni razlog bez pretpostavki o sjedenju.
8. Sastavi jutarnji pregled sna, HRV-a, Body Batteryja i jučerašnje aktivnosti. Navedi koliko su podaci stari.
9. Usporedi zadnjih 14 dana s prethodnih 14 po broju treninga i trajanju.
10. Prikaži večernji pregled i pitaj me za feedback ako je danas zabilježen trening.

Za satni kontekst koristi `get_daily_coaching_context` s `mode=hourly`. Ako je status `insufficient_data`, nema dovoljno dokaza za preporuku. Samo otvaranje dodatka ne pokreće zakazane zadatke. Za provjeru već izvršenog jednokratnog testa usporedi vrijeme odgovora s privatnim auditom. Ne ponavljaj test bez novog naloga.

Za stvarni odrađeni trening koristi `get_strength_workout`. Alat `get_workout` prikazuje samo izolirani testni predložak. Ova verzija ne mijenja Garmin podatke i ne šalje trening na sat.

## Privatni planovi za sat

Nakon [zasebnog uparivanja](CONNECT_IQ.md) odaberi Garmin Workout i zatraži izmjenu samo privatnog plana.

- „Prikaži privatne planove i aktivnu verziju.”
- „U probnom planu 1 zamijeni Dumbbell Curl vježbom Dumbbell Hammer Curl. Želim tri serije po osam ponavljanja sa 6 kg i minutu odmora između serija. Ostalo zadrži. Pokaži razlike prije spremanja.”
- „Potvrđujem prikazane izmjene. Spremi privatni plan i ponovno provjeri serije.”

Na satu otvori Moj trening. START dohvaća podatke, UP prikazuje serije, UP i DOWN listaju, START vraća na pregled. Za preuzimanje u Garminove treninge potvrdi START kad se pojavi ponuda. Ako piše Neprovjereno, provjeri popis na satu. Verzije mogu ostati zasebno. Prikaz serija sam po sebi ne snima aktivnost.

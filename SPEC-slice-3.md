# Komad 3: vožnja na datum, prave adrese, objava rute

## Cilj
Marko pretražuje vožnje za stvarni datum, od svoje prave adrese do prave adrese. Kao vozač objavi svoju rutu u pet koraka (kao u prototipu, `dWiz`), vidi je u "Moje rute", može je isključiti ili otkazati jedan dan.

Komad je velik, pa se gradi u tri dijela. Svaki dio ima svoje testove i svoj commit, a aplikacija nakon svakog radi:
- **3a** vožnja na datum (pretraga po datumu, otkazani dani u bazi)
- **3b** prave adrese u pretrazi (Photon) i pretraga po koordinatama
- **3c** vozač: prekidač "Tražim vožnju / Nudim vožnju", Moje rute, Nova ruta s kartom

## Nije u ovom komadu
Zahtjevi i odobravanje, gumb "Pošalji zahtjev", testna ploča "Simuliraj vozača" (komad 4). Današnja vožnja (komad 5). Brisanje i uređivanje objavljene rute (ruta se samo isključuje). Pravo planiranje rute po cestama (OSRM i sl.): vrijeme vožnje je procjena. Skrivanje vožnji koje su danas već prošle (otvoreno pitanje 4).

## 3a: vožnja na datum

**Model**
- Ruta i dalje ima dane u tjednu (`days`, 0 = ponedjeljak) i broj mjesta u autu (`seats`).
- Nova tablica `route_cancellations(route_id, ride_date date, created_at)`, primarni ključ `(route_id, ride_date)`: vozač ne vozi taj datum.
- Slobodna mjesta za datum = `seats` minus prihvaćeni zahtjevi za taj datum. Zahtjeva još nema (komad 4), pa je zasad jednako `seats`. Funkcija `free_seats(route_id, ride_date)` postoji već sada, da komad 4 promijeni samo nju.

**Pretraga**
- `match_routes` i `explain_routes` primaju `ride_date date` umjesto `day int`. Dan u tjednu računa se iz datuma.
- Novi razlog u "Zašto se vožnja prikazuje ili ne": "Vozač je otkazao taj dan".
- Funkcije ne odbijaju prošle datume (zbog stalnih testova); ekran nudi samo danas i sljedećih 13 dana.

**Ekran pretrage**
- Polje "Dan" postaje "Datum": popis "Danas", "Sutra", pa "Sri 10. 12." do 13 dana unaprijed. Zadano: "Sutra". Datum je po vremenu uređaja (Zagreb).
- Rezultati u naslovu pokazuju datum, npr. "Pon 4. 1. · 7:30".

## 3b: prave adrese u pretrazi

**Pretraga adresa**
- Polja "Odakle" i "Kamo" postaju polja za upis s prijedlozima (Photon, OpenStreetMap). Prijedlozi nakon 3 upisana znaka, 300 ms nakon zadnjeg tipkanja, najviše 5, s prednošću za Zagreb i samo u Hrvatskoj.
- Prijedlog se prikazuje kao "Ulica broj, mjesto". Odabrana adresa pamti ime i koordinate.
- Dok je polje prazno, ispod se nude **testne adrese** iz seeda (o1 do o6, d1 do d4), jer su izmišljene rute oko njih. Tako i dalje možeš ponoviti pretrage iz `expected.json`.
- Zadnjih 5 odabranih adresa pamti se na uređaju (localStorage) i nudi prve.
- Ispod polja piše "Adrese: © OpenStreetMap". Kad Photon ne radi: "Pretraga adresa ne radi. Provjeri vezu." i testne adrese ostaju dostupne.

**Baza**
- `match_routes` i `explain_routes` primaju koordinate: `from_lat, from_lng, to_lat, to_lng` umjesto ključeva adresa. Pravila poklapanja se ne mijenjaju.
- `ride_map(route_id)` vraća samo točke rute; polazište i cilj aplikacija već zna.
- Tablica `addresses` ostaje kao popis testnih adresa.

## 3c: vozač

**Prekidač na vrhu**: "Tražim vožnju / Nudim vožnju", kao `seg()` u prototipu. Odabir se pamti na uređaju.

**Moje rute** (prototip `dRoutes`, bez zahtjeva i današnje vožnje)
- Kartica rute: "Početak → kraj", dani ("Pon–Pet" ili "Pon, Sri"), polazak, cijena po osobi, broj mjesta, prekidač "Aktivna".
- Na kartici "Otkaži dan": popis datuma u sljedećih 14 dana kad ruta vozi. Otkazan datum piše se ispod ("Ne vozi: Sri 10. 12.") s gumbom "Vrati".
- Bez ruta: "Još nemaš objavljenih ruta."
- Gumb na dnu "Nova ruta". Ako profil nema auto: umjesto gumba "Za objavu rute dodaj auto u profilu" i gumb koji otvara Profil.

**Nova ruta** (prototip `dWiz`, pet koraka s trakom napretka)
1. **Relacija**: Odakle i Kamo, ista polja s prijedlozima kao u pretrazi.
2. **Točke**: karta (Leaflet, OpenStreetMap pločice) s polazištem i ciljem.
   - Točka ukrcaja: sama adresa polazišta ili jedna od do 3 postojeće točke drugih ruta unutar 1000 m (s udaljenošću "160 m od adrese"). Isto za iskrcaj kod cilja.
   - Usputne točke (neobavezno): do 4 postojeće točke uz ravnu liniju između ukrcaja i iskrcaja, unutar 700 m od linije, kao `midCands` u prototipu. "Putnici mogu ući i izaći samo na točkama tvoje rute."
   - Karta prikazuje odabrane točke redom i liniju među njima.
3. **Vrijeme**: dani vožnje (Pon do Ned, zadano Pon–Pet), polazak (korak 5 min, zadano 7:30), "Povratna vožnja" s vremenom natrag (zadano uključeno, 16:30).
4. **Cijena**: slobodna mjesta 1 do 4 (zadano 3), cijena po putniku 1,00 do 4,00 € u koracima od 0,50 € (zadano 2,50 €). Poruke kao u prototipu ("Najniža cijena je 1,00 €.").
5. **Pregled**: relacija, ukrcaj, iskrcaj, usputno, dani, polazak (i povratak), mjesta, cijena, auto. Gumb "Objavi rutu".
- Nakon objave: "Ruta je aktivna. Putnici je sada mogu naći." i gumb "Moje rute".
- Gumb natrag vraća korak; iz prvog koraka u Moje rute, bez spremanja.

**Pravila objave** (provjerava baza, ne samo ekran)
- Ruta dobiva auto i registraciju iz profila u trenutku objave.
- 2 do 6 točaka, svaka s imenom od 1 do 60 znakova i koordinatama u Hrvatskoj.
- Ukrcaj i iskrcaj barem 1 km zračne udaljenosti.
- Vrijeme do točke je procjena kao u prototipu: ukupno `max(8, round(udaljenost × 1,3 / 500))` minuta, usputne točke razmjerno položaju na liniji.
- Povratna vožnja je druga ruta s istim točkama obrnutim redom.
- Najviše 10 aktivnih ruta po vozaču.

**Baza**
- Ruta ima `id` koji baza sama stvori. Izravno pisanje u `routes`, `route_stops` i `route_cancellations` nije dopušteno; sve ide kroz funkcije:
  - `publish_route(points, days, dep_min, return_dep_min, seats, price_cents)` vraća id-ove novih ruta
  - `my_routes()`: samo moje rute, s točkama i otkazanim datumima
  - `set_route_active(route_id, active)`, `cancel_ride_day(route_id, ride_date)`, `restore_ride_day(route_id, ride_date)`: samo za vlastitu rutu
  - `stop_candidates(lat, lng, max_m)`: imena i koordinate postojećih točaka, bez vozača i registracija
- Sve samo za prijavljene. Neprijavljeni ne dobiva ništa.

## Provjera
1. Svih 7 pretraga iz `expected.json` daje iste rezultate kad se ključ adrese zamijeni koordinatama iz seeda, a dan datumom u tjednu od 4. 1. 2027. (ponedjeljak).
2. Otkazan dan: r1 otkazan za pon 4. 1. 2027. ne pojavljuje se u pretrazi A, uz razlog "Vozač je otkazao taj dan". Za uto 5. 1. pojavljuje se. Nakon "Vrati" opet se pojavljuje.
3. `publish_route` stvara rutu s Markovim autom i registracijom, točkama redom i procijenjenim vremenima; s povratkom stvara i obrnutu rutu.
4. Objava se odbija za: cijenu 0,50 € ili 4,50 €, 0 ili 5 mjesta, bez dana, jednu točku, ukrcaj i iskrcaj bliže od 1 km, koordinate izvan Hrvatske, profil bez auta, 11. aktivnu rutu.
5. Tuđu rutu ne mogu isključiti ni otkazati joj dan. `my_routes` vraća samo moje rute. Neprijavljeni ne može pozvati nijednu funkciju.
6. Moja objavljena ruta ne pojavljuje se u mojoj pretrazi ("Tvoja vlastita ruta"), a drugi testni korisnik je pronađe. Isključena ruta se ne pronalazi.
7. `stop_candidates` vraća točke unutar zadane udaljenosti, najbliže prve, bez vozača i registracije.
8. Pretvaranje Photon odgovora u "Ulica broj, mjesto" testira se na spremljenom primjeru odgovora, bez mreže.
9. Ostali testovi iz komada 1, 2 i 2b i dalje prolaze.
10. Ručno (Marko): prava adresa u pretrazi daje prijedloge; objava rute od kuće do posla; ruta vidljiva u Moje rute; otkazivanje i vraćanje dana.

## Otvorena pitanja za Marka (zadana odluka u zagradi)
1. Detalji vožnje: shematska karta ili prava karta s pločicama? (shematska ostaje)
2. Zadani datum u pretrazi. (sutra)
3. Testne adrese kao prijedlozi dok je polje prazno. (da)
4. Skrivati današnje vožnje koje su već prošle? (kasnije, s komadom 5)

## Vanjske usluge
- Photon (`photon.komoot.io`) dobiva upisani tekst adrese. Bez ključa, za jednog korisnika lokalno besplatno.
- OpenStreetMap pločice za kartu: navodi se "© OpenStreetMap", bez ključa.
- Prije pravih korisnika treba provjeriti uvjete i privatnost obje usluge (zapisano u ROADMAP.md).

## Gotovo kad
Svih deset provjera prolazi, testovi i build su zeleni, migracije su na Supabaseu bez gubitka Markova profila i ruta, i Marko je ručno objavio jednu rutu i pronašao vožnju od svoje prave adrese.

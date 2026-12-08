# Komad 4: zahtjevi i odobravanje

## Cilj
Kao putnik, Marko na detaljima vožnje pošalje zahtjev za mjesto. Izmišljeni vozač zahtjev prihvati, odbije ili ga pusti da istekne, a to Marko pokreće s testne ploče "Simuliraj vozača". Kao vozač, Marko na svojoj ruti dobiva zahtjeve izmišljenih putnika i prihvaća ih ili odbija. Prihvaćeni zahtjevi smanjuju broj slobodnih mjesta za taj datum.

Komad se gradi u dva dijela. Svaki dio ima svoje testove i svoj commit, a aplikacija nakon svakog radi:
- **4a** putnik: "Pošalji zahtjev", čekanje, ishod, "Moje vožnje", testna ploča "Simuliraj vozača"
- **4b** vozač: zahtjevi u "Moje rute", Prihvati i Odbij, testna ploča "Simuliraj putnika"

## Nije u ovom komadu
- Današnja vožnja i njezini statusi: krenuo, blizu, na točki, kraj vožnje, putnici koji nisu došli, "Simuliraj vožnju" (sve je to komad 5). Potvrđena vožnja u ovom komadu prikazuje samo stanje "Potvrđeno".
- Ocjene.
- Obavijesti. Putnik vidi odgovor kad je u aplikaciji.
- Više mjesta u jednom zahtjevu: jedan zahtjev je uvijek jedno mjesto.
- Poruke između putnika i vozača.

## Model

**Tablica `ride_requests`**
- `id` uuid
- `route_id`, `ride_date` date
- `passenger_id`: profil putnika. To je ili Marko, ili izmišljeni putnik iz seeda (profil bez `auth_user_id`).
- `board_seq`, `alight_seq`: točke rute, ukrcaj prije iskrcaja
- `status`: `pending`, `accepted`, `declined`, `expired`, `cancelled` (otkazao putnik) ili `driver_cancelled` (vozač je otkazao dan ili isključio rutu)
- `created_at`, `decided_at`

**Seed i baza**
- Baza dobiva 3 izmišljena putnika bez auta: Ivana M. (4,8), Petar K. (4,9) i Lana B. (4,7). Dodaje ih migracija 0010, ne `seed.sql`, da stignu i na Supabase bez ponovnog punjenja.
- Tablica je zatvorena za API kao i ostale. Sve ide kroz funkcije.

**Slobodna mjesta**
- `free_seats(route_id, ride_date)` = `seats` minus broj prihvaćenih zahtjeva za taj datum. Mijenja se samo ova funkcija; pretraga i detalji je već koriste.
- Zahtjev na čekanju ne drži mjesto. Mjesto se zauzima tek prihvaćanjem.

**Istek (15 min)**
- Zahtjev na čekanju istječe 15 minuta nakon slanja, ili ranije ako prođe vrijeme ukrcaja.
- Nema pozadinskog posla. Funkcije koje pišu (i `my_requests`) prvo spreme istekle kao `expired`; pretraga ih čita kao istekle i bez spremanja.
- Vrijeme se računa po zagrebačkom vremenu (`Europe/Zagreb`).
- Broj 15 je konstanta na jednom mjestu, u `request_settings` (uz granicu od 13 dana unaprijed).

## Pravila (provjerava baza)

**Slanje zahtjeva**
- Samo prijavljeni, i samo s vlastitim profilom.
- Vožnja na taj datum mora se još pojaviti u putnikovoj pretrazi:
  - ruta je aktivna i vozi taj dan
  - dan nije otkazan
  - ima slobodnih mjesta
  - nije putnikova vlastita ruta
  - vrijeme ukrcaja još nije prošlo
- Ukrcaj i iskrcaj šalje klijent iz rezultata pretrage. Baza provjerava da su točke te rute i da je ukrcaj prije iskrcaja.
- Najviše jedan zahtjev na čekanju u isto vrijeme. Poruka: "Već čekaš odgovor na jedan zahtjev."
- Za istu vožnju (ruta i datum) samo jedan zahtjev. Ponovni zahtjev nakon odbijanja ili isteka nije moguć.

**Odluka vozača**
- Prihvatiti ili odbiti može samo vlasnik rute, i samo zahtjev na čekanju.
- Prihvaćanje se odbija ako više nema mjesta: "Nema više slobodnih mjesta za taj dan."
- Kad se popuni zadnje mjesto, ostali zahtjevi na čekanju za taj datum ostaju na čekanju i istječu, kao u prototipu. Ovo je otvoreno pitanje 2.

**Otkazivanje**
- Putnik može otkazati zahtjev na čekanju ili prihvaćenu vožnju dok vrijeme ukrcaja ne prođe. Otkazivanjem prihvaćene vožnje mjesto se oslobađa.
- Vozač otkaže dan ili isključi rutu: svi zahtjevi na čekanju i prihvaćeni zahtjevi za te datume postaju `driver_cancelled`. Prije toga ekran pita "Imaš N potvrđenih putnika. Otkazati?"

**Pretraga** (pravilo 6 iz komada 1)
- Odbijeni ili istekli zahtjev skriva tu vožnju iz putnikove pretrage za taj datum. Razlozi:
  - "Vozač je odbio tvoj zahtjev"
  - "Vozač nije odgovorio na tvoj zahtjev"
- Vožnja na koju putnik već ima zahtjev na čekanju ili prihvaćen zahtjev i dalje se prikazuje. Kartica tada ima oznaku "Zahtjev poslan" ili "Potvrđeno", umjesto da je moguć drugi zahtjev.
- Parametar `declined` iz klijenta se uklanja. Baza zna odbijene zahtjeve.

**Privatnost**
- Registraciju auta putnik vidi tek kad mu je zahtjev prihvaćen: daje je samo `my_requests()` za prihvaćeni zahtjev, a pretraga je ni sada ne vraća.
- Vozač vidi ime i ocjenu putnika te ukrcaj i iskrcaj, a ne vidi putnikove adrese.

## 4a: putnik

**Detalji vožnje**
- Na dnu je gumb "Pošalji zahtjev".
- Ako je zahtjev već poslan, gumb otvara čekanje ili potvrđenu vožnju.

**Čekanje** (prototip `pWait`)
- Naslov "Zahtjev poslan", "Čekamo Filipa" i "Vozač odgovara u roku od 15 minuta."
- Traka i tekst "Još 12 min" prema stvarnom vremenu.
- Gumb "Otkaži zahtjev".
- Ekran provjerava stanje svakih 10 sekundi i kad se aplikacija vrati u prvi plan.

**Ishod**
- **Prihvaćeno** (prototip `pConfirm`, samo prvi korak): "Vožnja potvrđena".
  - vozač, auto i registracija
  - točka ukrcaja, datum i planirani polazak
  - "Plaćaš 2,00 € gotovinom"
  - gumb "Otkaži vožnju"
- **Odbijeno ili isteklo** (prototip `pDeclined`): "Vozač ne može primiti zahtjev" ili "Vozač nije odgovorio", te "Pogledaj slične vožnje."
  - Gumb "Slične vožnje" ponovi istu pretragu, u kojoj te vožnje više nema.
- **Vozač otkazao:** "Vozač je otkazao vožnju za taj dan" i isti gumb.

**Moje vožnje**
- Na ekranu pretrage, iznad obrasca, nalazi se popis zahtjeva na čekanju i prihvaćenih vožnji od danas nadalje.
  - Na kartici su datum, vrijeme, vozač, ukrcaj i stanje: "Čeka odgovor" ili "Potvrđeno".
  - Klik otvara čekanje ili potvrđenu vožnju.
- Odgovor koji putnik još nije vidio (prihvaćeno, odbijeno, isteklo, otkazano) prikazuje se jednom na vrhu: "Filip je prihvatio tvoj zahtjev za Pon 4. 1."

**Testna ploča "Simuliraj vozača"**
- Prikazuje se samo dok Marko ima zahtjev na čekanju, i to samo prema izmišljenom vozaču.
- Na dnu ekrana čekanja, uočljivo označena kao testna. Gumbi: "Vozač prihvaća", "Vozač odbija", "Istek 15 min".
- Mijenja stvarne podatke u bazi:
  - "Vozač prihvaća" vrijedi kao prihvaćanje i provjerava mjesta
  - "Istek 15 min" pomakne vrijeme slanja 15 minuta unatrag

## 4b: vozač

**Moje rute** (prototip `dRoutes`)
- Na vrhu je odjeljak "Zahtjevi (N)", gdje je N broj zahtjeva na čekanju.
- Kartica zahtjeva: "Ivana M. traži mjesto", "★ 4,8 · Pon 4. 1. u 7:50" i "Heinzelova ulica → Radnička cesta 80". Na dnu su gumbi "Odbij" i "Prihvati", a nakon odluke stanje "Prihvaćeno" ili "Odbijeno".
- Prikazuju se zahtjevi na čekanju te odluke za vožnje od danas nadalje.
- Na kartici rute uz broj mjesta piše koliko ih je zauzeto za najbliži dan vožnje, na primjer "Pon 4. 1.: 1 od 3 zauzeto".
- Ekran provjerava nove zahtjeve svakih 10 sekundi.
- Kartica "Današnja vožnja" ostaje za komad 5.

**Testna ploča "Simuliraj putnika"**
- Na dnu ekrana Moje rute, uočljivo označena kao testna.
- "Novi zahtjev" stvara zahtjev izmišljenog putnika za Markovu aktivnu rutu:
  - za najbliži datum kad ruta vozi i vrijeme ukrcaja još nije prošlo
  - ukrcaj na prvoj točki, iskrcaj na zadnjoj
  - putnik je prvi od trojice koji za taj datum još nema zahtjev
- "Istek 15 min" pušta najstariji zahtjev na čekanju da istekne.
- Ako Marko nema aktivnu rutu, poruka je "Prvo objavi rutu."

## Baza (funkcije)
- Putnik:
  - `request_ride(route_id, ride_date, board_seq, alight_seq)` vraća id zahtjeva
  - `my_requests()`
  - `cancel_request(request_id)`
  - `mark_seen(request_id)`
- Vozač:
  - `route_requests()`: zahtjevi za moje rute
  - `decide_request(request_id, accept boolean)`
- Testna ploča:
  - `sim_driver_decide(request_id, outcome)`: samo za Markov zahtjev prema izmišljenom vozaču; outcome je `accept`, `decline` ili `expire`
  - `sim_passenger_request()`: izmišljeni putnik traži najbližu vožnju jedne od Markovih aktivnih ruta
  - `sim_expire()`: istječe najstariji zahtjev izmišljenog putnika na čekanju za Markove rute
- Mijenjaju se: `free_seats`, `explain_routes` i `match_routes` (razlozi i oznaka zahtjeva, bez `declined`), `cancel_ride_day` i `set_route_active` (otkazuju zahtjeve).
- Sve funkcije su samo za prijavljene i rade samo nad vlastitim zahtjevima i rutama. Neprijavljeni ne dobiva ništa.

## Provjera
1. Marko pošalje zahtjev za r13 (Filip T.) iz pretrage A za pon 4. 1. 2027. Zahtjev je na čekanju, a r13 se i dalje prikazuje s oznakom "Zahtjev poslan".
2. Drugi zahtjev dok prvi čeka odbija se ("Već čekaš odgovor na jedan zahtjev."). Isto vrijedi za drugi zahtjev na istu vožnju, za vlastitu rutu, za otkazan dan, za dan kad ruta ne vozi i za točke koje nisu na ruti ili su obrnutim redom.
3. Prihvaćanje: slobodna mjesta za r13 za taj datum padnu s 1 na 0, pa r13 nestaje iz pretrage drugih s razlogom "Nema slobodnih mjesta". Za uto 5. 1. mjesta su opet 1. Marko vidi registraciju tek nakon prihvaćanja.
4. Odbijanje: r13 se Marku za taj datum ne prikazuje, uz razlog "Vozač je odbio tvoj zahtjev". Za drugi datum prikazuje se.
5. Istek: zahtjev stariji od 15 minuta postaje `expired` pri prvom čitanju, s razlogom "Vozač nije odgovorio na tvoj zahtjev". Zahtjev kojem je prošlo vrijeme ukrcaja također istječe.
6. Otkazivanje prihvaćene vožnje vraća mjesto. Otkazivanje nakon vremena ukrcaja se odbija.
7. Vozač: Marko prihvaća i odbija samo zahtjeve za svoje rute. Prihvaćanje kad nema mjesta se odbija. Tuđi zahtjev javlja grešku.
8. Otkazan dan ili isključena ruta: prihvaćeni zahtjevi i zahtjevi na čekanju za te datume postaju `driver_cancelled`, a putnik to vidi.
9. Testna ploča ne može mijenjati zahtjev u kojem je druga strana pravi korisnik, ni tuđu rutu. Neprijavljeni ne može pozvati nijednu funkciju. Tablica `ride_requests` je zatvorena za API.
10. Svih 7 pretraga iz `expected.json` i ostali testovi iz komada 1 do 3 i dalje prolaze kad nema zahtjeva.
11. Ručno (Marko), u oba smjera:
    - zahtjev, pa prihvaćanje s testne ploče
    - drugi zahtjev, pa odbijanje
    - treći zahtjev, pa istek
    - na svojoj ruti: "Novi zahtjev", pa Prihvati

## Otvorena pitanja za Marka (zadana odluka u zagradi)
1. Smije li putnik imati dvije potvrđene vožnje isti dan, na primjer na posao i natrag? (da, ograničen je samo jedan zahtjev na čekanju u isto vrijeme)
2. Kad se popuni zadnje mjesto, što s ostalim zahtjevima na čekanju za taj dan? (ostaju na čekanju i istječu; druga mogućnost je da se odmah odbiju s razlogom "Vožnja je popunjena")
3. Do kada putnik smije otkazati potvrđenu vožnju? (do vremena ukrcaja; komad 5 ga može ograničiti na "dok vozač nije krenuo", kao u prototipu)
4. Tekst "Nema naplate." u prototipu nakon odbijanja: plaćanje je gotovinom, pa ga izostavljam. (izostavljen)

## Gotovo kad
Svih jedanaest provjera prolazi, testovi i build su zeleni, migracija je na Supabaseu bez gubitka Markova profila i ruta, i Marko je ručno prošao zahtjeve u oba smjera.

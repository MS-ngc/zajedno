# Komad 5: današnja vožnja

## Cilj
Kao vozač, Marko na dan vožnje otvori "Današnju vožnju", pritisne "Kreni" i javlja dolazak na točke ukrcaja. Na kraju označi putnike koji nisu došli i završi vožnju.

Kao putnik, Marko na potvrđenoj vožnji prati događaje: vozač je krenuo, stiže, na točki je, vožnja je u tijeku, stigli ste. Izmišljeni vozač te događaje pokreće s testne ploče "Simuliraj vožnju".

Komad se gradi u dva dijela. Svaki dio ima svoje testove i svoj commit, a aplikacija nakon svakog radi:
- **5a** vozač: Današnja vožnja, Kreni, dolazak na točke, Završi vožnju, tko nije došao
- **5b** putnik: događaji na potvrđenoj vožnji, testna ploča "Simuliraj vožnju"

## Nije u ovom komadu
- Ocjene. Prototip nakon vožnje nudi "Ocijeni vozača", ali ocjene su u ROADMAP-u pod "Kasnije".
- Živa karta i lokacija vozača. Prema odluci u `CLAUDE.md` dolazak se prikazuje kao događaji. Vrijeme "stiže za N min" je procjena iz vremena polaska i planiranih minuta do točke, bez GPS-a.
- Obavijesti. Putnik vidi događaj kad je u aplikaciji.
- Prijava problema i spor oko plaćanja.

## Događaji

Vožnja (ruta i datum) ima tijek koji pokreće vozač:

| Vozač | Što to znači |
|---|---|
| Kreni | Vozač je krenuo s prve točke. |
| Na točki: X | Vozač stoji na točki X i čeka putnike. |
| Krećem dalje | Putnici s točke X su u autu; vozač vozi dalje. |
| Završi vožnju | Vožnja je gotova; vozač je označio tko nije došao. |

- "Na točki" i "Krećem dalje" postoje samo za točke na kojima netko ulazi. Na ostalim točkama vozač ne stiska ništa.
- Točke idu redom. Vozač može preskočiti točku, na primjer kad je putnik otkazao, ali se ne može vratiti na raniju.

**Što vidi putnik**, izračunato iz tijeka vožnje:

| Stanje | Kad | Tekst |
|---|---|---|
| Potvrđeno | vozač još nije krenuo | "Vozač još nije krenuo" |
| Vozač je na putu | krenuo, a do ukrcaja ima više od 3 min | "Stiže oko 7:48 (za 6 min)" |
| Vozač stiže | procijenjeni dolazak za 3 min ili manje | "Stiže za 1 min" |
| Vozač je na točki ukrcaja | vozač je javio dolazak na putnikovu točku | "Čeka te: Ozaljska 38" |
| Vožnja u tijeku | vozač je krenuo dalje s putnikove točke | "Iskrcaj: Radnička cesta 60" |
| Stigli ste | prošlo je procijenjeno vrijeme do iskrcaja, ili je vožnja završena | "Hvala na zajedničkoj vožnji" |

- **Kreni** znači da je vozač krenuo prema prvoj točki.
- **Procjena dolaska na točku** je kasnije od dva vremena:
  - planirano vrijeme na toj točki
  - zadnji javljeni događaj (Kreni, ili Krećem dalje s neke točke) + razlika planiranih minuta (`offset_min`) između te točke i ciljne
- Vozač koji krene ranije zato ne stiže "prije plana". Onaj koji kasni pomiče procjenu.
- Prag "stiže" od 3 minute je konstanta na jednom mjestu.

## Pravila (provjerava baza)

**Kreni**
- Samo vlasnik rute, samo na dan vožnje (zagrebačko vrijeme).
- Ruta je aktivna, dan nije otkazan i ima barem jednog potvrđenog putnika.
- Kreni se može pritisnuti u bilo koje doba toga dana; vidi otvoreno pitanje 1.
- Dvaput pokrenuta vožnja javlja grešku "Vožnja je već krenula."

**Dolazak na točke**
- Na točki se može javiti samo nakon Kreni i prije kraja.
- Točka mora biti iza zadnje javljene i na njoj mora ulaziti barem jedan potvrđeni putnik.
- "Krećem dalje" moguće je samo s točke na kojoj vozač upravo stoji.

**Završi vožnju**
- Moguće nakon Kreni.
- Svi potvrđeni putnici su unaprijed označeni kao da su se vozili. Vozač isključuje samo one koji nisu došli, prema odluci iz `CLAUDE.md`.
- Zahtjev postaje `completed`, s oznakom `rode` (vozio se ili nije došao).
- Broj vožnji (`rides` u profilu) raste za 1 vozaču i svakom putniku koji se vozio.
- Vožnja koja nije završena do ponoći završava se sama, sa svim putnicima kao da su se vozili. To radi prva funkcija koja čita vožnje, kao istek zahtjeva u komadu 4.

**Otkazivanje**
- Putnik može otkazati potvrđenu vožnju dok vozač ne javi dolazak na njegovu točku, kao u prototipu. Time se zamjenjuje pravilo iz komada 4 ("do vremena ukrcaja").
- Vozač ne može otkazati dan ni isključiti rutu dok je vožnja toga dana u tijeku: "Vožnja je u tijeku. Završi je prije otkazivanja."

**Privatnost**
- Putnik vidi samo događaje svoje vožnje, ne i druge putnike.
- Vozač vidi imena putnika, točke i vremena ukrcaja, kao u komadu 4.

## 5a: vozač

**Moje rute**
- Nova kartica "Današnja vožnja" na vrhu (prototip `dRoutes`): "Pon · 7:50 · 2 putnika" i oznaka "Otvori".
- Kartica se prikazuje za svaku vožnju današnjeg dana koja ima potvrđene putnike i nije završena, na primjer vožnju na posao i natrag.

**Današnja vožnja** (prototip `dRide`)
- **Naslov:** "Današnja vožnja", ispod "Knežija → Radnička cesta 80 · 7:50".
- **Kartica stanja:**
  - "Još nisi krenuo · Putnici čekaju na točkama"
  - "Vožnja u tijeku · Sljedeća točka: X"
  - "Na točki X"
- **Popis "Putnici po redu ukrcaja":** ime, točka, planirano vrijeme. Putnik koji je otkazao ostaje na popisu s oznakom "Otkazao".
- **Gumbi:**
  - prije polaska: "Kreni"
  - u vožnji: "Na točki: X" za sljedeću točku s putnicima
  - na točki: "Krećem dalje"
  - nakon zadnje točke s putnicima: "Završi vožnju"; ranije je dostupna poveznica "Završi vožnju sada"
- **"Otvori navigaciju":** otvara Google Maps s uputama do sljedeće točke (vidi Vanjske usluge).

**Završi vožnju** (prototip `dEnd`)
- Pitanje "Tko se vozio?", s tekstom "Svi su označeni kao da su se vozili. Isključi samo one koji nisu došli."
- Uz svakog putnika je prekidač "Vozio se" / "Nije došao".
- Na dnu: "Putnika u vožnji 2 od 3" i "Gotovinom od putnika 5,00 €".
- **Završni ekran** (prototip `dFin`): "Vožnja je završena", "2 od 3 putnika se vozilo." te "Neodazivanje je zabilježeno." ako netko nije došao.

**Testna ploča u Mojim rutama** (dodano pri gradnji)
- "Putnik za danas": izmišljeni putnik odmah dobiva potvrđeno mjesto na današnjoj vožnji jedne od Markovih aktivnih ruta, i kad je vrijeme polaska prošlo. Ulazi na prvoj točki na kojoj još nitko ne ulazi. Funkcija `sim_today_passenger()`.

## 5b: putnik

**Vožnja potvrđena** (prototip `pConfirm`)
- Ekran iz komada 4 dobiva:
  - karticu stanja s tekstom iz tablice gore i trakom napretka
  - vremensku crtu od šest koraka (Potvrđeno … Stigli ste)
- "Otkaži vožnju" se prikazuje dok vozač ne javi dolazak na putnikovu točku.
- Ekran provjerava stanje svakih 10 sekundi.

**Kraj vožnje**
- "Stigli ste · Hvala na zajedničkoj vožnji" prikazuje se jednom, kao odgovor u komadu 4, i vožnja nestaje iz "Moje vožnje".
- Ako je vozač označio "Nije došao", putnik vidi "Vozač je zabilježio da nisi došao."

**Moje vožnje**
- Kartica vožnje u tijeku pokazuje stanje ("Vozač stiže za 1 min") umjesto "Potvrđeno".

**Testna ploča "Simuliraj vožnju"** (prototip)
- Na ekranu potvrđene vožnje, samo kad je vozač izmišljen. Gumbi:
  - "Vozač pritišće Kreni"
  - "Dalje u vremenu": sljedeći korak: stiže, na točki, krećem dalje, stigli ste
  - "Vozač završava vožnju"
- Radi i za potvrđenu vožnju na drugi datum, ne samo danas. Tako se može probati u bilo koje doba dana, jer su izmišljene vožnje ujutro. Pravi vozač (Marko) i dalje može krenuti samo na dan vožnje.
- Simulirana vožnja (`ride_runs.sim`) ne čeka planirano vrijeme: procjena je samo iz događaja. Kreni stavlja dolazak za 6 min, "Dalje u vremenu" pomiče vrijeme tako da procjena padne na 2 min, a kasnije da prođe vrijeme do iskrcaja.

## Baza
- **Tablica `ride_runs(route_id, ride_date, started_at, at_seq, at_time, departed, finished_at)`:** jedan red po vožnji koja je krenula. Zatvorena je za API.
- **`ride_requests`** dobiva status `completed` i stupac `rode`.
- **Vozač:**
  - `today_rides()`
  - `ride_view(route_id, ride_date)`: ruta, tijek vožnje, točke s brojem putnika koji ulaze i putnici, u jednom odgovoru
  - `start_ride`
  - `arrive_at_stop(route_id, ride_date, seq)`
  - `depart_stop`
  - `finish_ride(route_id, ride_date, no_show uuid[])`
- **Putnik:** `my_requests()` dobiva stanje vožnje, procijenjeni dolazak i oznaku `rode`.
- **Testna ploča:** `sim_ride_step(request_id, step)`, samo za Markovu potvrđenu vožnju s izmišljenim vozačem.
- **Mijenjaju se:** `cancel_request`, `cancel_ride_day` i `set_route_active` (pravila otkazivanja gore).
- Sve funkcije su samo za prijavljene i rade samo nad vlastitim rutama i zahtjevima.

## Provjera
1. Kreni: radi samo vlasniku, samo danas, samo s potvrđenim putnikom. Odbija se za tuđu rutu, drugi datum, otkazan dan, vožnju bez putnika i drugi put.
2. Na točki: samo za točku s putnicima koja je iza zadnje javljene. Preskakanje točke je dopušteno, vraćanje nije. Krećem dalje samo s točke na kojoj vozač stoji.
3. Stanja putnika: za r13 s polaskom u 7:30 i Kreni u 7:20 putnik vidi "Vozač je na putu, za 10 min". U 7:28 vidi "Vozač stiže". Nakon "Na točki: Ozaljska 38" vidi "na točki", nakon "Krećem dalje" "Vožnja u tijeku", a nakon procijenjenog vremena do iskrcaja "Stigli ste".
4. Završi vožnju: svi putnici su `completed`, isključeni imaju `rode = false`, a `rides` raste vozaču i onima koji su se vozili.
5. Vožnja nezavršena do ponoći završava se sama, sa svima kao da su se vozili.
6. Putnik ne može otkazati nakon dolaska vozača na njegovu točku. Vozač ne može otkazati dan ni isključiti rutu dok je vožnja u tijeku.
7. Testna ploča radi samo za Markov zahtjev prema izmišljenom vozaču. Neprijavljeni ne može pozvati nijednu funkciju. Putnik ne vidi druge putnike.
8. Svi testovi iz komada 1 do 4 i dalje prolaze.
9. Ručno (Marko):
   - kao vozač: s testnim putnikom za danas Kreni, Na točki, Krećem dalje, Završi, jedan "Nije došao"
   - kao putnik: potvrđena vožnja kroz sve korake s testne ploče

## Otvorena pitanja za Marka (zadana odluka u zagradi)
1. Od kada vozač smije pritisnuti Kreni? (bilo kad na dan vožnje; druga mogućnost je najranije 60 min prije polaska)
2. Treba li "Na točki" za svaku točku s putnicima, ili samo Kreni i Završi kao u prototipu, s procjenom za sve ostalo? (za svaku točku s putnicima; bez toga "na točki" i "u tijeku" bi bili samo nagađanje)
3. Nezavršena vožnja do ponoći: završiti je sama sa svim putnicima kao da su se vozili? (da)
4. Ponavljano neodazivanje: samo se bilježi, bez posljedica? (da; posljedice su za kasnije, uz ocjene)

## Vanjske usluge
- "Otvori navigaciju" otvara poveznicu `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>` u novoj kartici. Google tada dobiva koordinate točke. Ništa se ne šalje dok vozač ne pritisne gumb. Waze može doći kasnije.

## Gotovo kad
Svih devet provjera prolazi, testovi i build su zeleni, migracije su na Supabaseu bez gubitka podataka, i Marko je ručno prošao vožnju kao vozač i kao putnik.

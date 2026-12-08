# Komad 2b: detalji vožnje

Odluka 7. 12. 2026.: detalji vožnje rade se odmah, a ne u komadu 4, jer se kartica u rezultatima nije mogla otvoriti. Gumb "Pošalji zahtjev" ostaje za komad 4.

## Cilj
Klik na karticu u rezultatima otvara "Detalji vožnje", kao u `prototype.html` (funkcija `pDetail`).

## Ekran
- Naslov "Detalji vožnje", gumb natrag vodi na rezultate iste pretrage.
- Shematska karta kao u prototipu: linija rute kroz sve točke, krug "ti" (polazište), kvadrat "tvoj cilj", jantarni krug na točki ukrcaja i jantarni kvadrat na točki iskrcaja, isprekidani hod od tebe do ukrcaja i od iskrcaja do cilja. Ispod: "○ ti · ● ukrcaj · ■ iskrcaj · □ tvoj cilj (shematski prikaz)".
- Kartica vozača: početno slovo, ime, ocjena i broj vožnji (ili "Nova osoba"), auto.
- Sažetak:
  - Ukrcaj: ime točke; ispod "7:30 · hod 160 m".
  - Iskrcaj: ime točke; ispod "hod do cilja 280 m".
  - Slobodno: "1 slobodno mjesto".
  - Cijena: "3,00 €"; ispod "gotovinom vozaču".
- Nema gumba na dnu (zahtjevi su komad 4). Registracija se ne prikazuje.

## Podaci
- `match_routes` i `explain_routes` vraćaju i `board_seq` i `alight_seq` (redni broj točke ukrcaja i iskrcaja).
- Nova funkcija `ride_map(route_id, from_key, to_key)`: koordinate polazišta, cilja i svih točaka rute, redom. Samo za prijavljene i samo za aktivne rute.

## Provjera
1. Pretraga A: Marija K. ukrcaj na točki 0 (Trešnjevački trg), iskrcaj na točki 2 (Radnička cesta 70). Pretraga D: Josip R. ukrcaj na točki 1.
2. `ride_map('r7', 'o4', 'd1')` vraća polazište, cilj i tri točke rute redom, s koordinatama iz seeda.
3. Neprijavljeni ne može pozvati `ride_map`; za neaktivnu rutu nema točaka; registracija se ne vraća.
4. Ostali testovi iz komada 1 i 2 i dalje prolaze.

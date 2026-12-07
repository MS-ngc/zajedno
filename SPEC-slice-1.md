# Komad 1: poklapanje na pravoj bazi

## Cilj
Vozač objavi rutu, putnik pretraži "odakle, kamo, dan, vrijeme" i dobije vožnje poredane po pravilima. Isti rezultati kao u `prototype.html`.

## Nije u ovom komadu
Prijava, zahtjevi i odobravanje, Današnja vožnja, ocjene, karta, autocomplete adresa, obavijesti, verifikacija vozača. Vozači su tekstualna imena iz seed podataka.

## Model podataka (nacrt)
- `addresses(key text pk, name text, geog geography(point))` za testne adrese.
- `routes(id text pk, owner_name text, rating numeric, rides int, car text, plate text, days int[], dep_min int, seats int, price_cents int, active bool)`
  - `days`: 0 = ponedjeljak … 6 = nedjelja. `dep_min`: minute od ponoći, polazak s prve točke.
- `route_stops(route_id, seq int, name text, geog geography(point), offset_min int)`
  - `offset_min`: minute od polaska s prve točke. Ukrcaj i iskrcaj su bilo koje dvije točke, ukrcaj prije iskrcaja.

Početni podaci su u `seed.sql`.

## Pravila poklapanja
Konstante na jednom mjestu:

| Konstanta | Zadano | Proširena pretraga |
|---|---|---|
| Najveći hod do ukrcaja | 500 m | 1000 m |
| Najveći hod od iskrcaja | 500 m | 1000 m |
| Najveća razlika u vremenu | 15 min | 30 min |

Vožnja se prikazuje ako su sve točke istinite:
1. Ruta je aktivna i vozi taj dan.
2. Postoji točka ukrcaja koja je najbliža polazištu, i nakon nje (po `seq`) točka iskrcaja najbliža cilju.
3. Hod = zračna udaljenost × 1,2, zaokruženo na 10 m, i unutar ograničenja.
4. Vrijeme na točki ukrcaja = `dep_min + offset_min`. Razlika prema željenom vremenu unutar ograničenja.
5. Barem jedno slobodno mjesto.
6. Vožnja nije u popisu odbijenih za tog putnika (kasnije; za sada prazan popis).

Poredak: 1) ukupni hod (ukrcaj + iskrcaj), 2) manja apsolutna razlika u vremenu, 3) niža cijena. Prvi rezultat ima oznaku "Najbolje poklapanje".

## SQL funkcija (nacrt, nije pokretana)
```sql
-- match_routes(from_key text, to_key text, day int, time_min int, relaxed bool)
-- vraća: route_id, owner_name, rating, rides, price_cents, seats,
--        board_stop, alight_stop, walk_board_m, walk_alight_m, board_min, diff_min
-- Za svaku aktivnu rutu koja vozi taj dan:
--   ukrcaj = točka s najmanjim ST_Distance do polazišta
--   iskrcaj = točka s najmanjim ST_Distance do cilja među točkama s većim seq od ukrcaja
-- walk_m = round(ST_Distance * 1.2 / 10) * 10
-- filtriraj po ograničenjima, poredaj po (walk_board_m + walk_alight_m, abs(diff_min), price_cents)
```
Funkciju napiši i pokreni na lokalnoj bazi (`supabase start`).

## Provjera (obavezna)
`expected.json` sadrži 7 pretraga i točne očekivane rezultate izračunate iz prototipa. Svaka mora proći u automatskom testu, uključujući redoslijed.
- A: Trešnjevka → Radnička cesta 80, pon 07:30: Filip T. (160/280 m), Marija K. (300/230 m), Ivan P. (420/200 m).
- B: ista pretraga proširena: ista tri plus Tomislav H.
- C: Knežija → Radnička, pon 07:45: samo Davor S. (puna ruta Mario V. se ne prikazuje).
- D: Dubrava → Radnička, pon 07:00: Josip R. (ukrcaj na srednjoj točki rute).
- E: Radnička → Trešnjevka, pon 16:30: Marta V. (povratna vožnja).
- F: ista kao A, ali subota: nema rezultata.
- G: Jarun → Avenija Dubrovnik, sri 07:20: Luka M.

Test mora provjeriti i zašto se vožnja ne prikazuje (npr. suprotan smjer, prevelik hod, razlika u vremenu), jer to Marko koristi pri testiranju.

## Gotovo kad
- `seed.sql` se učita u lokalnu bazu bez grešaka.
- Svih 7 pretraga iz `expected.json` prolazi.
- Jednostavan ekran za pretragu (odakle, kamo, dan, vrijeme) i popis rezultata s hodom, razlikom u vremenu, mjestima i cijenom, izgledom kao u prototipu.
- Marko može otvoriti aplikaciju na mobitelu preko lokalne adrese ili probne objave.

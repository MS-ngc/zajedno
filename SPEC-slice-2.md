# Komad 2: prijava i profil

## Cilj
Marko se prijavi e-mailom i lozinkom, ispuni svoj profil i tek onda pretražuje vožnje. Izmišljeni vozači postaju profili u bazi, a pravila pristupa vrijede po korisniku. Pretraga daje iste rezultate kao u komadu 1.

## Nije u ovom komadu
Registracija iz aplikacije, zaboravljena lozinka, promjena e-maila, više pravih korisnika, prekidač "Tražim vožnju / Nudim vožnju" i sve vozačke funkcije (komad 3), vožnja na datum, zahtjevi, prave adrese, fotografija profila, ocjene.

## Račun
- Jedan pravi korisnik, Marko. Račun Marko otvara sam u Supabaseu: Authentication > Users > Add user > Create new user, s uključenim "Auto Confirm User". Tako ne treba slanje e-maila ni tajni ključ na računalu.
- U Supabaseu se isključi samostalna registracija (Authentication > Sign In / Providers > "Allow new users to sign up" isključeno).
- Lozinka se nigdje ne zapisuje: ni u repozitorij, ni u `.env`, ni u testove.

## Model podataka (nacrt)
- `profiles(id uuid pk, auth_user_id uuid unique null references auth.users on delete cascade, display_name text, rating numeric null, rides int default 0, car text null, plate text null, created_at timestamptz default now())`
  - Izmišljeni korisnici imaju `auth_user_id = null`: ne mogu se prijaviti.
  - Markov profil nastaje kad prvi put spremi ekran Profil.
  - `display_name`: 2 do 40 znakova, prikazuje se ovako kako je upisano ("Marija K.").
  - `rating` je prazan dok korisnik nema ocjena. Prikaz: "Nova osoba" umjesto zvjezdica.
  - `car` i `plate`: oba prazna ili oba ispunjena. Registracija se sprema velikim slovima.
- `routes`: `owner_name` se zamjenjuje s `owner_id uuid references profiles`. `rating` i `rides` sele s rute na profil (ocjena pripada osobi, ne ruti). `car` i `plate` ostaju na ruti, jer vozač može imati više auta.
- `seed.sql`: 14 izmišljenih vozača kao profili sa stalnim uuid-ovima, rute pokazuju na njih. Imena, ocjene i broj vožnji ostaju isti kao u komadu 1.

## Pravila pristupa
Neprijavljeni korisnik ne vidi ništa: ni adrese, ni pretragu.

| Što | Prijavljeni korisnik |
|---|---|
| Svoj profil | čita i mijenja; može ga stvoriti samo za sebe |
| Tuđi profil | ne čita izravno; ime, ocjenu i broj vožnji dobiva samo kroz pretragu |
| Adrese | čita |
| Rute i točke | ne čita izravno; samo kroz `match_routes` i `explain_routes` |
| Registracija tuđeg auta | nikad (ni kroz pretragu) |

Pretraga dobiva sedmo pravilo iz prototipa: vlastita ruta se ne prikazuje, uz razlog "Tvoja vlastita ruta". Marko još nema ruta (komad 3), ali pravilo se testira s rutom dodijeljenom testnom korisniku.

## Ekrani
Tekstovi su na hrvatskom, izgled prema `prototype.html` (polja, gumbi, kartice). Prototip nema ove ekrane, pa vrijede opisi ispod.

**Prijava** (kad nisi prijavljen)
- Logo i "Zajedno", naslov "Prijava".
- Polja "E-mail" i "Lozinka", gumb "Prijavi se".
- Greške: "Pogrešan e-mail ili lozinka." / "Nema veze s poslužiteljem. Pokušaj ponovno."
- Prijava ostaje zapamćena nakon zatvaranja aplikacije.

**Profil**
- Prvi put nakon prijave: naslov "Tvoj profil", tekst "Ovako te vide vozači i putnici." Pretraga se ne otvara dok profil nije spremljen.
- Polja: "Ime" (primjer: Marko S.), prekidač "Vozim auto", a kad je uključen: "Auto" (primjer: Škoda Octavia, srebrna) i "Registracija" (primjer: ZG 1234-AB).
- Gumb "Spremi". Greške uz polje: "Upiši ime (2 do 40 znakova)." / "Upiši auto i registraciju."
- Kasnije se otvara iz kruga s početnim slovom gore desno na ekranu pretrage. Tada ima gumb natrag i, na dnu, "Odjavi se".

**Pretraga i rezultati**: kao u komadu 1. Ime, ocjena i broj vožnji dolaze iz profila vozača; bez ocjene piše "Nova osoba".

## Tehnički dogovor
- Supabase Auth, e-mail i lozinka, preko `@supabase/supabase-js`.
- Testovi i dalje rade na PGlite bazi. Za njih se doda zamjena za Supabaseov `auth` (tablica `auth.users` i funkcija `auth.uid()`, koja čita `request.jwt.claims` kao na Supabaseu), samo u testovima, nikad u migracijama.
- Lokalna zamjena za Supabase u `npm run dev` (iz komada 1) se uklanja: prijava radi samo na pravom Supabaseu. Testovi je ne trebaju.
- Migracije idu kao nove datoteke (`0004_...`). `npm run db:push -- --reset` i dalje ponovno gradi bazu; Markov račun u `auth.users` pritom ostaje, a profil se ponovno ispuni na ekranu Profil.

## Provjera (obavezna)
Automatski testovi:
1. Svih 7 pretraga iz `expected.json` daje iste rezultate kao u komadu 1 (regresija: imena, ocjene i broj vožnji sada dolaze iz profila).
2. Neprijavljeni (`anon`): ne čita adrese, ne poziva `match_routes` ni `explain_routes`, ne čita profile.
3. Prijavljeni korisnik A: čita i mijenja svoj profil; ne čita i ne mijenja profil korisnika B; ne može stvoriti profil s tuđim `auth_user_id`.
4. Prijavljeni korisnik ne čita `routes`, `route_stops` ni tuđu registraciju, ni izravno ni kroz pretragu (rezultat pretrage nema polje `plate`).
5. Ograničenja profila: prekratko ili predugo ime, auto bez registracije i registracija bez auta se odbijaju.
6. Vlastita ruta se ne prikazuje i ima razlog "Tvoja vlastita ruta".
7. Vozač bez ocjene: pretraga vraća praznu ocjenu, ekran pokazuje "Nova osoba".

`npm run check:remote` provjerava Supabase s prijavljenim korisnikom. E-mail i lozinku pita u terminalu i ne sprema ih.

## Gotovo kad
- Svi testovi prolaze lokalno i `npm run check:remote` prolazi na Supabaseu.
- Marko se prijavi na mobitelu, ispuni profil, pretražuje i dobije iste rezultate kao u komadu 1.
- Nakon odjave aplikacija pokazuje samo ekran Prijava, a podaci se ne mogu dohvatiti bez prijave.

## Pitanja za Marka prije gradnje
- **Detalji vožnje** (klik na karticu): ući u ovaj komad, bez gumba "Pošalji zahtjev"? Prijedlog: ne, ostaje za komad 4 sa zahtjevima, a do tada kartica ne izgleda kao gumb.
- **Ime**: jedno polje "Marko S." ili ime i prezime odvojeno, a aplikacija sama skraćuje? Prijedlog: jedno polje, kao u prototipu.

# Zajedno (radni naziv)

Aplikacija za zajedničke vožnje do posla u Zagrebu. Vozač objavi stalnu rutu s fiksnim točkama ukrcaja i iskrcaja, putnik upiše "kamo i kada" i dobije vožnje poredane po tome koliko mora hodati. Plaćanje je gotovinom između putnika i vozača; aplikacija ne dira novac.

Vlasnik proizvoda: Marko (dizajn i produkt). Ti pišeš kod, Marko odlučuje o proizvodu i izgledu.

## Jezik
- Sučelje i poruke korisniku: hrvatski.
- Kod, nazivi, komentari i commit poruke: engleski.

## Stack
- TypeScript, React, Vite, PWA (installable, bez native koda).
- Supabase: Postgres + PostGIS, prijava e-mailom i lozinkom, Row Level Security.
- Poklapanje se računa u bazi (SQL funkcija), ne u klijentu.
- Prava pretraga adresa i karta na OpenStreetMap podacima (besplatno, bez ključa). U prvom komadu adrese su još iz tablice `addresses`.

## Kako se aplikacija sada koristi (odluka 7. 12. 2026.)
- Aplikacija radi lokalno; Marko je pokreće i jedini je developer. Ništa se ne objavljuje na internetu.
- Postoji jedan pravi korisnik, Marko, s e-mailom i lozinkom. Račun Marko otvara sam u Supabaseu (Add user, Auto Confirm), bez slanja e-maila i bez tajnog ključa na računalu. Lozinka nikad ne ide u repozitorij.
- Marko je istovremeno putnik i vozač (prekidač "Tražim vožnju" / "Nudim vožnju", kao u prototipu).
- Svi ostali vozači i putnici su izmišljeni podaci iz seeda. Ono što oni rade (prihvaćanje, odbijanje, istek, Kreni) pokreće se s testne ploče, kao "Simuliraj vozača" i "Simuliraj vožnju" u prototipu. Testna ploča mijenja stvarne podatke u bazi.
- Sve ostalo radi stvarno: baza, pravila pristupa, zahtjevi, statusi.
- Izvan opsega dok Marko ne kaže drugačije: pravna pitanja, provjera vozača, objava na internetu, obavijesti, više korisnika. Redoslijed komada je u `ROADMAP.md`.

## Odluke koje se ne mijenjaju bez Marka
- Fiksne točke ukrcaja: putnik ulazi samo na točkama koje je vozač odredio.
- Cijena po putniku 1,00–4,00 €, jedna cijena po ruti, gotovina.
- Vozač odobrava svaki zahtjev (odgovor u 15 min).
- Dolazak vozača prikazuje se kao događaji (krenuo, blizu, na točki), ne kao živa karta. Vozač koristi vanjsku navigaciju.
- Potvrda na kraju vožnje znači "vožnja je bila", ne "plaćeno". Putnici su unaprijed označeni kao da su se vozili, vozač isključuje samo one koji nisu došli.
- Pravila poklapanja nalaze se u `SPEC-slice-1.md`. Brojke su konstante u jednom mjestu, ne razasute po kodu.

## Izgled
Referenca je `prototype.html` (klikabilni prototip): otvori ga u pregledniku i prati ekrane i tekstove.
- Boje: marka `#12456B`, signal `#F6B01E` (samo "Najbolje poklapanje" i točke ukrcaja), podloga `#F3F5F9`, kartice `#FFFFFF`, tekst `#0E2233`. Zelena i crvena samo za statuse.
- Tamni način rada je definiran u prototipu.
- Fontovi: Bricolage Grotesque (naslovi, cijene, vremena), Figtree (tekst). Tabularni brojevi.
- Mobile first, ekran 390 px širine.

## Radni dogovor
- Radi u malim koracima i nakon svakog predloži commit.
- Ništa ne dodaji izvan trenutnog komada (najnoviji `SPEC-slice-N.md`). Ako vidiš da nešto fali, napiši to Marku umjesto da gradiš.
- Za svaku funkciju prvo napiši test, pa kod. Za poklapanje testovi su u `expected.json`.
- Ne spremaj ključeve ni lozinke u repozitorij.

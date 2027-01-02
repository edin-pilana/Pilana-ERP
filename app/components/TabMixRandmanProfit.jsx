"use client";
import React, { useState, useMemo } from 'react';
import SmartChart from './SmartChart';
import { formatBrojBHS } from '../utils/dateHelpers';
import { Users, Trees, Layers, Printer, Download } from 'lucide-react';

const izracunajKataloskuCijenuPoM3 = (kat, deb, sir, duz) => {
    let cijenaPoM3 = parseFloat(kat?.cijena || 580);
    const katJm = String(kat?.default_jedinica || 'm3').toLowerCase();
    if (kat && katJm !== 'm3' && deb > 0 && sir > 0 && duz > 0) {
        const vol1Kom = (deb / 100) * (sir / 100) * (duz / 100);
        if (katJm === 'kom' && vol1Kom > 0) cijenaPoM3 = cijenaPoM3 / vol1Kom;
        else if (katJm === 'm1' && (duz / 100) > 0 && vol1Kom > 0) cijenaPoM3 = (cijenaPoM3 * (duz / 100)) / vol1Kom;
        else if (katJm === 'm2' && ((sir / 100) * (duz / 100)) > 0 && vol1Kom > 0) cijenaPoM3 = (cijenaPoM3 * (sir / 100) * (duz / 100)) / vol1Kom;
    }
    return cijenaPoM3;
};

const formatTopUdio = (mapaVolumena, ukupnoM3, maxStavki = 2) => {
    const entries = Object.entries(mapaVolumena || {})
        .filter(([, v]) => v > 0.0001)
        .sort((a, b) => b[1] - a[1]);
    if (entries.length === 0 || ukupnoM3 <= 0) return '—';
    return entries
        .slice(0, maxStavki)
        .map(([naziv, v]) => `${naziv} (${Math.round((v / ukupnoM3) * 100)}%)`)
        .join(', ');
};

export function izracunajMixRandmanProfit({
    trupciBaza = [],
    prorezLogBaza = [],
    paketiBaza = [],
    radniNaloziBaza = [],
    ponudeBaza = [],
    racuniBaza = [],
    otpremniceBaza = [],
    katalogBaza = [],
    radniciBaza = [],
    reklamacijeBaza = [],
    efektivniOd = '',
    efektivniDo = '',
    izracunajTacanVolumenStavkePaketa,
}) {
    const uOpsegu = (datumStr, createdAtStr) => {
        let d = String(datumStr || '').split('T')[0];
        if (!d && createdAtStr) {
            const dt = new Date(createdAtStr);
            if (!isNaN(dt.getTime())) {
                d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            }
        }
        if (!d) return false;
        return d >= efektivniOd && d <= efektivniDo;
    };

    const izvuciDatum = (datumStr, createdAtStr) => {
        let d = String(datumStr || '').split('T')[0];
        if (!d && createdAtStr) {
            const dt = new Date(createdAtStr);
            if (!isNaN(dt.getTime())) {
                d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            }
        }
        return d || '';
    };

    const volFn = izracunajTacanVolumenStavkePaketa || ((p) => parseFloat(p.kolicina_final || 0) || 0);
    const trupciMap = new Map(trupciBaza.map((t) => [t.id, t]));
    const rnMap = new Map(radniNaloziBaza.map((r) => [r.id, r]));
    const ponudeMap = new Map(ponudeBaza.map((p) => [p.id, p]));

    const satnice = radniciBaza.map((r) => parseFloat(r.bruto_satnica || 0)).filter((v) => v > 0);
    const prosjecnaSatnicaKM = satnice.length > 0 ? satnice.reduce((s, v) => s + v, 0) / satnice.length : 12;

    // 1. DNEVNI MIX PROREZANIH TRUPACA (dobavljači + klase po danima)
    const dnevniMixMap = {};
    let periodUlazTrupacaM3 = 0;
    let periodTrosakTrupacaKM = 0;
    const periodDobavljaciVol = {};
    const periodKlaseVol = {};

    const logoviUPeriodu = prorezLogBaza.filter((l) => uOpsegu(l.datum, l.created_at));
    logoviUPeriodu.forEach((l) => {
        const d = izvuciDatum(l.datum, l.created_at);
        if (!d) return;
        const tr = trupciMap.get(l.trupac_id);
        const vol = parseFloat(tr?.kontrolna_zapremina || l.zapremina || tr?.zapremina || 0) || 0;
        if (vol <= 0) return;
        const dobavljac = String(tr?.sumarija || 'NEPOZNAT DOBAVLJAČ').trim().toUpperCase();
        const klasa = String(tr?.klasa || 'STANDARD').trim().toUpperCase();
        const vrsta = String(tr?.vrsta || 'OSTALO').trim().toUpperCase();
        const rawNab = parseFloat(tr?.nabavna_vrijednost || 0);
        const trosakKM = rawNab > 0 ? rawNab : vol * 185;

        if (!dnevniMixMap[d]) {
            dnevniMixMap[d] = {
                datum: d,
                ulazM3: 0,
                trosakKM: 0,
                dobavljaciVol: {},
                klaseVol: {},
                stavke: [],
            };
        }
        dnevniMixMap[d].ulazM3 += vol;
        dnevniMixMap[d].trosakKM += trosakKM;
        dnevniMixMap[d].dobavljaciVol[dobavljac] = (dnevniMixMap[d].dobavljaciVol[dobavljac] || 0) + vol;
        dnevniMixMap[d].klaseVol[klasa] = (dnevniMixMap[d].klaseVol[klasa] || 0) + vol;
        dnevniMixMap[d].stavke.push({
            trupac_id: l.trupac_id,
            dobavljac,
            klasa,
            vrsta,
            vol,
            trosakKM,
        });

        periodUlazTrupacaM3 += vol;
        periodTrosakTrupacaKM += trosakKM;
        periodDobavljaciVol[dobavljac] = (periodDobavljaciVol[dobavljac] || 0) + vol;
        periodKlaseVol[klasa] = (periodKlaseVol[klasa] || 0) + vol;
    });

    // Cijena po m3 za svaki Radni Nalog (iz Računa -> Ponude -> Kataloga)
    const rnCijenaPoM3Map = {};
    radniNaloziBaza.forEach((rn) => {
        const ponudaId = rn.broj_ponude || rn.ponuda_id || null;
        const vezanaPonuda = ponudaId ? ponudeMap.get(ponudaId) : null;
        const vezaneOtp = otpremniceBaza.filter((o) => {
            const ost = String(o.status || '').toUpperCase().trim();
            if (ost === 'OBRISANO' || ost === 'STORNIRANO') return false;
            return o.broj_veze === rn.id || (ponudaId && o.broj_veze === ponudaId);
        });
        const otpIds = new Set(vezaneOtp.map((o) => o.id).filter(Boolean));
        const vezaniRacuni = racuniBaza.filter((r) => {
            const rst = String(r.status || '').toUpperCase().trim();
            if (rst === 'STORNIRANO' || rst === 'OBRISANO') return false;
            return r.broj_veze === rn.id || (ponudaId && r.broj_veze === ponudaId) || (r.broj_veze && otpIds.has(r.broj_veze));
        });

        const finalniPaketi = paketiBaza.filter((p) => {
            if (!(p.rn_id === rn.id || p.broj_veze === rn.id)) return false;
            const st = String(p.status || '').toUpperCase().trim();
            if (st === 'POTROŠENO_U_DORADI' || st === 'POVRAT_REKLAMACIJA') return false;
            if (String(p.paket_id || '').toUpperCase().endsWith('-R')) return false;
            return true;
        });
        const ukM3 = finalniPaketi.reduce((s, p) => s + volFn(p), 0);

        let prihodNalogaKM = 0;
        if (vezaniRacuni.length > 0) {
            prihodNalogaKM = vezaniRacuni.reduce((sum, r) => {
                const raw = parseFloat(r.ukupno_bez_pdv || r.ukupno_sa_pdv || 0);
                return sum + (String(r.valuta || 'KM').toUpperCase() === 'EUR' ? raw * 1.95583 : raw);
            }, 0);
        } else if (vezanaPonuda && parseFloat(vezanaPonuda.ukupno_bez_pdv || vezanaPonuda.ukupno_sa_pdv || 0) > 0) {
            const raw = parseFloat(vezanaPonuda.ukupno_bez_pdv || vezanaPonuda.ukupno_sa_pdv || 0);
            prihodNalogaKM = String(vezanaPonuda.valuta || 'KM').toUpperCase() === 'EUR' ? raw * 1.95583 : raw;
        }
        if (prihodNalogaKM > 0 && ukM3 > 0) {
            rnCijenaPoM3Map[rn.id] = prihodNalogaKM / ukM3;
        }
    });

    const procijeniVrijednostPaketaKM = (p, m3) => {
        const rnId = p.rn_id || (p.broj_veze && p.broj_veze !== 'SLOBODNA_ROBA' ? p.broj_veze : '');
        if (rnId && rnCijenaPoM3Map[rnId] > 0) {
            return m3 * rnCijenaPoM3Map[rnId];
        }
        const deb = parseFloat(p.debljina || 0);
        const sir = parseFloat(p.sirina || 0);
        const duz = parseFloat(p.duzina || 0);
        const kat =
            katalogBaza.find((k) => k.sifra === p.sifra_proizvoda) ||
            katalogBaza.find((k) => k.naziv === p.naziv_proizvoda && parseFloat(k.visina || 0) === deb && parseFloat(k.sirina || 0) === sir && parseFloat(k.duzina || 0) === duz) ||
            katalogBaza.find((k) => k.naziv === p.naziv_proizvoda);
        return m3 * izracunajKataloskuCijenuPoM3(kat, deb, sir, duz);
    };

    // 2. PAKETI U PERIODU (Pilanski primarni izlaz za randman + finalni paketi za prihod)
    const paketiUPeriodu = paketiBaza.filter((p) => {
        if (!uOpsegu(p.datum_yyyy_mm || p.datum, p.created_at)) return false;
        if (String(p.paket_id || '').toUpperCase().endsWith('-R')) return false;
        if (String(p.status || '').toUpperCase().trim() === 'POVRAT_REKLAMACIJA') return false;
        return volFn(p) > 0;
    });

    // Mapa djelimično otpremljenih FIFO količina
    const djelimicnoPoPaketuMap = {};
    const pIdsSet = new Set(paketiUPeriodu.map((p) => p.paket_id).filter(Boolean));
    otpremniceBaza.forEach((o) => {
        const ost = String(o.status || '').toUpperCase().trim();
        if (ost === 'OBRISANO' || ost === 'STORNIRANO' || ost === 'KREIRANA') return;
        (Array.isArray(o.stavke_jsonb) ? o.stavke_jsonb : []).forEach((st) => {
            if (st?.tip_utovara === 'DJELIMICNO' && st?.lager_umanjen && st?.paket_id && pIdsSet.has(st.paket_id)) {
                djelimicnoPoPaketuMap[st.paket_id] = (djelimicnoPoPaketuMap[st.paket_id] || 0) + (parseFloat(st.kolicina_obracun || 0) || 0);
            }
        });
    });

    const dnevniIzlazPilaneMap = {};
    let periodIzlazPilaneM3 = 0;
    let periodFinalniPrihodKM = 0;
    let periodFinalniM3 = 0;

    const obradjeniDjel = new Set();
    const obogaceniPaketi = paketiUPeriodu.map((p) => {
        let m3 = volFn(p);
        if (p.paket_id && djelimicnoPoPaketuMap[p.paket_id] && !obradjeniDjel.has(p.paket_id)) {
            m3 += djelimicnoPoPaketuMap[p.paket_id];
            obradjeniDjel.add(p.paket_id);
        }
        const m = String(p.masina || '').toUpperCase();
        const imaSirovinu = Array.isArray(p.ai_sirovina_ids)
            ? p.ai_sirovina_ids.length > 0
            : typeof p.ai_sirovina_ids === 'string' && p.ai_sirovina_ids.replace(/[{}"[\]\s]/g, '').length > 0;
        const jePilana = (m.includes('PILANA') || m.includes('BRENTA') || m === '') && !imaSirovinu;
        const jeFinalni = String(p.status || '').toUpperCase().trim() !== 'POTROŠENO_U_DORADI';
        const datum = izvuciDatum(p.datum_yyyy_mm || p.datum, p.created_at);
        const rnId = p.rn_id || (p.broj_veze && p.broj_veze !== 'SLOBODNA_ROBA' ? p.broj_veze : '');
        const rnObj = rnId ? rnMap.get(rnId) : null;
        const kupac = rnObj?.kupac_naziv ? String(rnObj.kupac_naziv).trim() : 'SLOBODNI LAGER (Bez naloga)';
        const prihodKM = jeFinalni ? procijeniVrijednostPaketaKM(p, m3) : 0;
        const pilanaVrijednostKM = procijeniVrijednostPaketaKM(p, m3);

        if (jePilana && datum) {
            if (!dnevniIzlazPilaneMap[datum]) {
                dnevniIzlazPilaneMap[datum] = { izlazM3: 0, vrijednostKM: 0 };
            }
            dnevniIzlazPilaneMap[datum].izlazM3 += m3;
            dnevniIzlazPilaneMap[datum].vrijednostKM += pilanaVrijednostKM;
            periodIzlazPilaneM3 += m3;
        }
        if (jeFinalni) {
            periodFinalniM3 += m3;
            periodFinalniPrihodKM += prihodKM;
        }

        return {
            ...p,
            tacanM3: m3,
            jePilana,
            jeFinalni,
            datum,
            rnId,
            kupac,
            prihodKM,
            pilanaVrijednostKM,
        };
    });

    const fabrickiYield = periodUlazTrupacaM3 > 0 && periodIzlazPilaneM3 > 0
        ? Math.min(0.95, Math.max(0.25, periodIzlazPilaneM3 / periodUlazTrupacaM3))
        : 0.62;
    const prosjecnaNabavnaPoM3 = periodUlazTrupacaM3 > 0
        ? periodTrosakTrupacaKM / periodUlazTrupacaM3
        : 185;
    const prosjecnaProdajnaPoM3Izlaza = periodFinalniM3 > 0
        ? periodFinalniPrihodKM / periodFinalniM3
        : 580;

    // =========================================================================
    // A) ANALIZA PO KUPCU (KADA PROIZVODIMO ZA NEKOG KUPCA — SA MIXOM SIROVINE)
    // =========================================================================
    const kupciMap = {};
    obogaceniPaketi.forEach((p) => {
        if (!kupciMap[p.kupac]) {
            kupciMap[p.kupac] = {
                kupac: p.kupac,
                naloziSet: new Set(),
                paketiIdsSet: new Set(),
                izlazPilanaM3: 0,
                finalniIzlazM3: 0,
                prihodKM: 0,
                utrosenoTrupacaM3: 0,
                trosakSirovineKM: 0,
                direktniTrupciSet: new Set(),
                dobavljaciVol: {},
                klaseVol: {},
                brojFazaDorade: 0,
            };
        }
        const k = kupciMap[p.kupac];
        if (p.rnId) k.naloziSet.add(p.rnId);
        if (p.paket_id) k.paketiIdsSet.add(p.paket_id);

        if (p.jePilana) k.izlazPilanaM3 += p.tacanM3;
        if (p.jeFinalni) {
            k.finalniIzlazM3 += p.tacanM3;
            k.prihodKM += p.prihodKM;
        } else {
            k.brojFazaDorade += 1;
        }

        // Atribucija utrošenih trupaca i MIX-a dobavljača/klasa za ovaj paket
        if (p.jePilana || (p.jeFinalni && !p.jePilana && k.izlazPilanaM3 === 0)) {
            const dMix = dnevniMixMap[p.datum];
            const dOut = dnevniIzlazPilaneMap[p.datum];

            if (dMix && dMix.ulazM3 > 0 && dOut && dOut.izlazM3 > 0 && p.jePilana) {
                // Proporcionalni udio ovog paketa u prorezanom MIX-u tog dana
                const udioPaketaUDanu = p.tacanM3 / dOut.izlazM3;
                const pripisanoUlazM3 = dMix.ulazM3 * udioPaketaUDanu;
                const pripisanoTrosakKM = dMix.trosakKM * udioPaketaUDanu;
                k.utrosenoTrupacaM3 += pripisanoUlazM3;
                k.trosakSirovineKM += pripisanoTrosakKM;
                Object.entries(dMix.dobavljaciVol).forEach(([dob, v]) => {
                    k.dobavljaciVol[dob] = (k.dobavljaciVol[dob] || 0) + v * udioPaketaUDanu;
                });
                Object.entries(dMix.klaseVol).forEach(([kl, v]) => {
                    k.klaseVol[kl] = (k.klaseVol[kl] || 0) + v * udioPaketaUDanu;
                });
            } else if (Array.isArray(p.ulaz_trupci_ids) && p.ulaz_trupci_ids.length > 0) {
                // Ako paket ima eksplicitne ulaz_trupci_ids iz smjene, uzmi sastav mixa iz tih trupaca, a volumen svedi na realni utrošak
                let sumaTrM3 = 0;
                let sumaTrKM = 0;
                const lokDob = {};
                const lokKl = {};
                p.ulaz_trupci_ids.forEach((tid) => {
                    const tr = trupciMap.get(tid);
                    if (!tr) return;
                    const v = parseFloat(tr.kontrolna_zapremina || tr.zapremina || 0) || 0;
                    const c = parseFloat(tr.nabavna_vrijednost || 0) > 0 ? parseFloat(tr.nabavna_vrijednost) : v * 185;
                    const dob = String(tr.sumarija || 'NEPOZNAT').trim().toUpperCase();
                    const kl = String(tr.klasa || 'STANDARD').trim().toUpperCase();
                    sumaTrM3 += v;
                    sumaTrKM += c;
                    lokDob[dob] = (lokDob[dob] || 0) + v;
                    lokKl[kl] = (lokKl[kl] || 0) + v;
                });
                const estUlazM3 = p.tacanM3 / fabrickiYield;
                const cijenaMixM3 = sumaTrM3 > 0 ? sumaTrKM / sumaTrM3 : prosjecnaNabavnaPoM3;
                k.utrosenoTrupacaM3 += estUlazM3;
                k.trosakSirovineKM += estUlazM3 * cijenaMixM3;
                if (sumaTrM3 > 0) {
                    Object.entries(lokDob).forEach(([dob, v]) => {
                        k.dobavljaciVol[dob] = (k.dobavljaciVol[dob] || 0) + (v / sumaTrM3) * estUlazM3;
                    });
                    Object.entries(lokKl).forEach(([kl, v]) => {
                        k.klaseVol[kl] = (k.klaseVol[kl] || 0) + (v / sumaTrM3) * estUlazM3;
                    });
                }
            } else {
                const estUlazM3 = p.tacanM3 / fabrickiYield;
                k.utrosenoTrupacaM3 += estUlazM3;
                k.trosakSirovineKM += estUlazM3 * prosjecnaNabavnaPoM3;
                if (periodUlazTrupacaM3 > 0) {
                    Object.entries(periodDobavljaciVol).forEach(([dob, v]) => {
                        k.dobavljaciVol[dob] = (k.dobavljaciVol[dob] || 0) + (v / periodUlazTrupacaM3) * estUlazM3;
                    });
                    Object.entries(periodKlaseVol).forEach(([kl, v]) => {
                        k.klaseVol[kl] = (k.klaseVol[kl] || 0) + (v / periodUlazTrupacaM3) * estUlazM3;
                    });
                }
            }
        }
    });

    const poKupcuLista = Object.values(kupciMap)
        .filter((k) => k.finalniIzlazM3 > 0 || k.izlazPilanaM3 > 0)
        .map((k) => {
            const efektivniIzlazM3 = k.finalniIzlazM3 > 0 ? k.finalniIzlazM3 : k.izlazPilanaM3;
            const utrosenoM3 = k.utrosenoTrupacaM3 > 0 ? k.utrosenoTrupacaM3 : efektivniIzlazM3 / fabrickiYield;
            const sirovinaKM = k.trosakSirovineKM > 0 ? k.trosakSirovineKM : utrosenoM3 * prosjecnaNabavnaPoM3;
            const fazniFaktor = k.brojFazaDorade > 0 ? 1.35 : 1.0;
            const trosakRadaKM = efektivniIzlazM3 * 1.6 * prosjecnaSatnicaKM * fazniFaktor;

            let trosakReklamacijaKM = 0;
            reklamacijeBaza
                .filter((r) => r.status === 'ODOBRENO' && k.paketiIdsSet.has(r.paket_id))
                .forEach((r) => {
                    const finMatch = String(r.napomena || '').match(/\[FinIznos:\s*([0-9.,]+)\s*(\w+)\]/i);
                    if (finMatch) {
                        const val = parseFloat(finMatch[1].replace(',', '.')) || 0;
                        const valuta = String(finMatch[2] || 'KM').toUpperCase();
                        trosakReklamacijaKM += valuta === 'EUR' || valuta === '€' ? val * 1.95583 : val;
                    } else {
                        trosakReklamacijaKM += (parseFloat(r.kolicina || 0) || 0) * 580;
                    }
                });

            const prihodKM = k.prihodKM > 0 ? k.prihodKM : efektivniIzlazM3 * prosjecnaProdajnaPoM3Izlaza;
            const ukupniTrosakKM = sirovinaKM + trosakRadaKM + trosakReklamacijaKM;
            const netoProfitKM = prihodKM - ukupniTrosakKM;
            const marzaProc = prihodKM > 0 ? (netoProfitKM / prihodKM) * 100 : 0;
            const iskoristenostProc = utrosenoM3 > 0 ? Math.min(99.9, (efektivniIzlazM3 / utrosenoM3) * 100) : 0;
            const profitPoM3Trupca = utrosenoM3 > 0 ? netoProfitKM / utrosenoM3 : 0;

            return {
                kupac: k.kupac,
                brojNaloga: k.naloziSet.size,
                utrosenoTrupacaM3: parseFloat(utrosenoM3.toFixed(3)),
                proizvedenoM3: parseFloat(efektivniIzlazM3.toFixed(3)),
                iskoristenostProc: parseFloat(iskoristenostProc.toFixed(1)),
                mixDobavljaci: formatTopUdio(k.dobavljaciVol, utrosenoM3, 2),
                mixKlase: formatTopUdio(k.klaseVol, utrosenoM3, 3),
                prihodKM: parseFloat(prihodKM.toFixed(2)),
                trosakSirovineKM: parseFloat(sirovinaKM.toFixed(2)),
                trosakRadaKM: parseFloat(trosakRadaKM.toFixed(2)),
                trosakReklamacijaKM: parseFloat(trosakReklamacijaKM.toFixed(2)),
                ukupniTrosakKM: parseFloat(ukupniTrosakKM.toFixed(2)),
                netoProfitKM: parseFloat(netoProfitKM.toFixed(2)),
                marzaProc: parseFloat(marzaProc.toFixed(1)),
                profitPoM3Trupca: parseFloat(profitPoM3Trupca.toFixed(2)),
            };
        })
        .sort((a, b) => b.netoProfitKM - a.netoProfitKM);

    // =========================================================================
    // B) ANALIZA PO DOBAVLJAČU & KLASI TRUPACA (PROPORCIONALNA MIX ATRIBUCIJA)
    // =========================================================================
    const dobavljaciAgg = {};
    const dobavljacKlasaAgg = {};

    Object.values(dnevniMixMap).forEach((dMix) => {
        if (dMix.ulazM3 <= 0) return;
        const dOut = dnevniIzlazPilaneMap[dMix.datum];
        const brojDobavljacaUDanu = Object.keys(dMix.dobavljaciVol).length;
        const jeMixDan = brojDobavljacaUDanu > 1;

        const izlazDanaM3 = dOut && dOut.izlazM3 > 0 ? dOut.izlazM3 : dMix.ulazM3 * fabrickiYield;
        const prihodDanaKM = dOut && dOut.vrijednostKM > 0 ? dOut.vrijednostKM : izlazDanaM3 * prosjecnaProdajnaPoM3Izlaza;

        dMix.stavke.forEach((st) => {
            const udioStavke = st.vol / dMix.ulazM3;
            const pripisanoIzlazM3 = izlazDanaM3 * udioStavke;
            const pripisanoPrihodKM = prihodDanaKM * udioStavke;
            const pripisanoRadKM = pripisanoIzlazM3 * 1.6 * prosjecnaSatnicaKM;

            // 1. Po dobavljaču
            if (!dobavljaciAgg[st.dobavljac]) {
                dobavljaciAgg[st.dobavljac] = {
                    dobavljac: st.dobavljac,
                    brojTrupaca: 0,
                    ulazTrupacaM3: 0,
                    mixUlazM3: 0,
                    izlazGradjeM3: 0,
                    trosakTrupacaKM: 0,
                    trosakRadaKM: 0,
                    prihodKM: 0,
                    klaseVol: {},
                    vrsteVol: {},
                };
            }
            const da = dobavljaciAgg[st.dobavljac];
            da.brojTrupaca += 1;
            da.ulazTrupacaM3 += st.vol;
            if (jeMixDan) da.mixUlazM3 += st.vol;
            da.izlazGradjeM3 += pripisanoIzlazM3;
            da.trosakTrupacaKM += st.trosakKM;
            da.trosakRadaKM += pripisanoRadKM;
            da.prihodKM += pripisanoPrihodKM;
            da.klaseVol[st.klasa] = (da.klaseVol[st.klasa] || 0) + st.vol;
            da.vrsteVol[st.vrsta] = (da.vrsteVol[st.vrsta] || 0) + st.vol;

            // 2. Po dobavljaču + klasi trupca
            const dkKey = `${st.dobavljac}|||${st.klasa}`;
            if (!dobavljacKlasaAgg[dkKey]) {
                dobavljacKlasaAgg[dkKey] = {
                    id: dkKey,
                    dobavljac: st.dobavljac,
                    klasa: st.klasa,
                    brojTrupaca: 0,
                    ulazTrupacaM3: 0,
                    mixUlazM3: 0,
                    izlazGradjeM3: 0,
                    trosakTrupacaKM: 0,
                    trosakRadaKM: 0,
                    prihodKM: 0,
                };
            }
            const dka = dobavljacKlasaAgg[dkKey];
            dka.brojTrupaca += 1;
            dka.ulazTrupacaM3 += st.vol;
            if (jeMixDan) dka.mixUlazM3 += st.vol;
            dka.izlazGradjeM3 += pripisanoIzlazM3;
            dka.trosakTrupacaKM += st.trosakKM;
            dka.trosakRadaKM += pripisanoRadKM;
            dka.prihodKM += pripisanoPrihodKM;
        });
    });

    const formatDobavljacRed = (item) => {
        const ukupniTrosakKM = item.trosakTrupacaKM + item.trosakRadaKM;
        const netoProfitKM = item.prihodKM - ukupniTrosakKM;
        const marzaProc = item.prihodKM > 0 ? (netoProfitKM / item.prihodKM) * 100 : 0;
        const iskoristenostProc = item.ulazTrupacaM3 > 0 ? Math.min(99.9, (item.izlazGradjeM3 / item.ulazTrupacaM3) * 100) : 0;
        const nabavnaPoM3 = item.ulazTrupacaM3 > 0 ? item.trosakTrupacaKM / item.ulazTrupacaM3 : 0;
        const profitPoM3Trupca = item.ulazTrupacaM3 > 0 ? netoProfitKM / item.ulazTrupacaM3 : 0;
        const udioUMixuProc = item.ulazTrupacaM3 > 0 ? Math.round((item.mixUlazM3 / item.ulazTrupacaM3) * 100) : 0;

        return {
            dobavljac: item.dobavljac,
            klasa: item.klasa || formatTopUdio(item.klaseVol, item.ulazTrupacaM3, 3),
            vrsta: item.vrsteVol ? formatTopUdio(item.vrsteVol, item.ulazTrupacaM3, 2) : '',
            brojTrupaca: item.brojTrupaca,
            ulazTrupacaM3: parseFloat(item.ulazTrupacaM3.toFixed(3)),
            izlazGradjeM3: parseFloat(item.izlazGradjeM3.toFixed(3)),
            iskoristenostProc: parseFloat(iskoristenostProc.toFixed(1)),
            nabavnaPoM3: parseFloat(nabavnaPoM3.toFixed(2)),
            trosakTrupacaKM: parseFloat(item.trosakTrupacaKM.toFixed(2)),
            trosakRadaKM: parseFloat(item.trosakRadaKM.toFixed(2)),
            prihodKM: parseFloat(item.prihodKM.toFixed(2)),
            netoProfitKM: parseFloat(netoProfitKM.toFixed(2)),
            marzaProc: parseFloat(marzaProc.toFixed(1)),
            profitPoM3Trupca: parseFloat(profitPoM3Trupca.toFixed(2)),
            udioUMixuProc,
        };
    };

    const poDobavljacuLista = Object.values(dobavljaciAgg)
        .map(formatDobavljacRed)
        .sort((a, b) => b.netoProfitKM - a.netoProfitKM);

    const poDobavljacKlasiLista = Object.values(dobavljacKlasaAgg)
        .map(formatDobavljacRed)
        .sort((a, b) => b.netoProfitKM - a.netoProfitKM);

    return {
        fabrickiYieldProc: parseFloat((fabrickiYield * 100).toFixed(1)),
        periodUlazTrupacaM3: parseFloat(periodUlazTrupacaM3.toFixed(3)),
        periodIzlazPilaneM3: parseFloat(periodIzlazPilaneM3.toFixed(3)),
        poKupcuLista,
        poDobavljacuLista,
        poDobavljacKlasiLista,
    };
}

export default function TabMixRandmanProfit({
    analiza,
    onPrintKupci,
    onPrintDobavljaci,
    onExcelKupci,
    onExcelDobavljaci,
}) {
    const [rezim, setRezim] = useState('KUPCI'); // 'KUPCI' | 'DOBAVLJACI'
    const [razloziPoKlasi, setRazloziPoKlasi] = useState(false);

    const aktivnaListaDobavljaca = razloziPoKlasi
        ? analiza.poDobavljacKlasiLista
        : analiza.poDobavljacuLista;

    const chartKupci = useMemo(() => {
        return (analiza.poKupcuLista || []).slice(0, 10).map((r) => ({
            naziv: r.kupac.length > 18 ? `${r.kupac.slice(0, 18)}…` : r.kupac,
            Iskoristenost: r.iskoristenostProc,
            Marza: r.marzaProc,
            ProfitKM: r.netoProfitKM,
        }));
    }, [analiza.poKupcuLista]);

    const chartDobavljaci = useMemo(() => {
        return (aktivnaListaDobavljaca || []).slice(0, 10).map((r) => {
            const lbl = razloziPoKlasi ? `${r.dobavljac} (${r.klasa})` : r.dobavljac;
            return {
                naziv: lbl.length > 20 ? `${lbl.slice(0, 20)}…` : lbl,
                Iskoristenost: r.iskoristenostProc,
                Marza: r.marzaProc,
                ProfitPoM3: r.profitPoM3Trupca,
            };
        });
    }, [aktivnaListaDobavljaca, razloziPoKlasi]);

    return (
        <div data-testid="analitika-mix-randman-panel" className="space-y-6 animate-in slide-in-from-bottom">
            {/* PREKIDAČ POGLEDA: KUPCI vs DOBAVLJAČI & KLASE U MIXU */}
            <div className="bg-theme-card p-4 rounded-2xl border border-theme-border shadow-xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="flex bg-theme-panel p-1.5 rounded-xl border border-theme-border gap-1.5">
                    <button
                        type="button"
                        data-testid="mix-view-kupci-btn"
                        onClick={() => setRezim('KUPCI')}
                        className={`px-4 py-2.5 rounded-lg text-[11px] font-black uppercase flex items-center gap-2 transition-all ${
                            rezim === 'KUPCI'
                                ? 'bg-teal-600 text-white shadow-lg'
                                : 'text-theme-muted hover:text-theme-text'
                        }`}
                    >
                        <Users size={15} /> Po Kupcu (Iskorištenost & Profit)
                    </button>
                    <button
                        type="button"
                        data-testid="mix-view-dobavljaci-btn"
                        onClick={() => setRezim('DOBAVLJACI')}
                        className={`px-4 py-2.5 rounded-lg text-[11px] font-black uppercase flex items-center gap-2 transition-all ${
                            rezim === 'DOBAVLJACI'
                                ? 'bg-emerald-600 text-white shadow-lg'
                                : 'text-theme-muted hover:text-theme-text'
                        }`}
                    >
                        <Trees size={15} /> Po Dobavljaču & Klasi (Mix Trupaca)
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {rezim === 'DOBAVLJACI' && (
                        <button
                            type="button"
                            onClick={() => setRazloziPoKlasi((v) => !v)}
                            className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase border flex items-center gap-1.5 transition-all ${
                                razloziPoKlasi
                                    ? 'bg-amber-600 text-white border-amber-400 shadow-md'
                                    : 'bg-theme-panel text-amber-400 border-amber-500/40 hover:border-amber-400'
                            }`}
                        >
                            <Layers size={13} />
                            {razloziPoKlasi ? '✓ Razloženo po Klasi Trupca' : 'Razloži po Klasi (I / II / III)'}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => (rezim === 'KUPCI' ? onPrintKupci?.() : onPrintDobavljaci?.(razloziPoKlasi))}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase flex items-center gap-1.5 shadow-md"
                    >
                        <Printer size={13} /> PDF Izvještaj (1 str.)
                    </button>
                    <button
                        type="button"
                        onClick={() => (rezim === 'KUPCI' ? onExcelKupci?.() : onExcelDobavljaci?.(razloziPoKlasi))}
                        className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-black uppercase flex items-center gap-1.5 shadow-md"
                    >
                        <Download size={13} /> Excel
                    </button>
                </div>
            </div>

            {rezim === 'KUPCI' ? (
                <div className="space-y-6">
                    <div className="bg-teal-950/25 border border-teal-500/30 p-4 rounded-2xl text-xs text-teal-200/90 leading-relaxed">
                        <b className="text-teal-300 uppercase">Kako sistem računa MIX za kupca:</b> Za svaku proizvodnju kupca sistem prati stvarni dnevni/smjenski mix prorezanih trupaca (udio svakog dobavljača i klase trupca u tom prorezu), računa tačnu <b>iskorištenost (randman %)</b> od trupca do gotovog paketa i oduzima stvarnu nabavnu cijenu tog mixa trupaca, rad i reklamacije od prodajne cijene.
                    </div>

                    {chartKupci.length > 0 && (
                        <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-2xl">
                            <SmartChart
                                chartId="analitika_mix_kupci"
                                title="🎯 Iskorištenost (%) i Neto Marža (%) po Kupcu"
                                subtitle="Poređenje tehničkog iskorištenja trupca i finansijske profitabilnosti po kupcima"
                                data={chartKupci}
                                xKey="naziv"
                                series={[
                                    { key: 'Iskoristenost', name: 'Iskorištenost (Randman)', color: '#14b8a6', unit: '%' },
                                    { key: 'Marza', name: 'Neto Marža', color: '#10b981', unit: '%' },
                                ]}
                                defaultType="bar"
                                unit="%"
                                height={260}
                            />
                        </div>
                    )}

                    <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-xl">
                        <h3 className="text-xs font-black uppercase text-teal-400 mb-4">
                            📋 Iskorištenost i Profitabilnost kada proizvodimo za Kupca ({analiza.poKupcuLista.length})
                        </h3>
                        <div className="overflow-x-auto custom-scrollbar">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-theme-panel text-slate-400 uppercase text-[10px]">
                                    <tr>
                                        <th className="p-3">Kupac</th>
                                        <th className="p-3 text-right">Utrošeno Trupaca</th>
                                        <th className="p-3 text-right">Gotova Roba</th>
                                        <th className="p-3 text-center">Iskorištenost</th>
                                        <th className="p-3">Mix Dobavljača & Klasa u Prorezu</th>
                                        <th className="p-3 text-right">Prihod (KM)</th>
                                        <th className="p-3 text-right">Sirovina + Rad</th>
                                        <th className="p-3 text-right">Neto Profit</th>
                                        <th className="p-3 text-center">Marža</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-theme-border">
                                    {analiza.poKupcuLista.length === 0 ? (
                                        <tr>
                                            <td colSpan="9" className="p-8 text-center text-slate-500 italic">
                                                Nema proizvedenih paketa u odabranom periodu.
                                            </td>
                                        </tr>
                                    ) : (
                                        analiza.poKupcuLista.map((r) => (
                                            <tr key={r.kupac} className="hover:bg-theme-panel/60 transition-colors">
                                                <td className="p-3 font-black text-theme-text">
                                                    {r.kupac}
                                                    <span className="block text-[9px] text-theme-muted font-bold">
                                                        {r.brojNaloga > 0 ? `${r.brojNaloga} radnih naloga` : 'Slobodna proizvodnja'}
                                                    </span>
                                                </td>
                                                <td className="p-3 text-right font-mono text-slate-300">{formatBrojBHS(r.utrosenoTrupacaM3, 3)} m³</td>
                                                <td className="p-3 text-right font-mono font-black text-sky-400">{formatBrojBHS(r.proizvedenoM3, 3)} m³</td>
                                                <td className="p-3 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                                        r.iskoristenostProc >= 60
                                                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                                                            : r.iskoristenostProc >= 48
                                                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                                                : 'bg-red-500/15 text-red-400 border-red-500/40'
                                                    }`}>
                                                        {formatBrojBHS(r.iskoristenostProc, 1)}%
                                                    </span>
                                                </td>
                                                <td className="p-3 text-[10px]">
                                                    <div className="text-theme-text font-bold truncate max-w-[230px]" title={r.mixDobavljaci}>{r.mixDobavljaci}</div>
                                                    <div className="text-amber-400/90 font-bold truncate max-w-[230px]" title={r.mixKlase}>Klase: {r.mixKlase}</div>
                                                </td>
                                                <td className="p-3 text-right font-black text-blue-400">{formatBrojBHS(r.prihodKM, 2)}</td>
                                                <td className="p-3 text-right text-amber-400">-{formatBrojBHS(r.ukupniTrosakKM, 2)}</td>
                                                <td className={`p-3 text-right font-black ${r.netoProfitKM >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                    {formatBrojBHS(r.netoProfitKM, 2)} KM
                                                    <span className="block text-[9px] text-theme-muted font-mono">
                                                        {formatBrojBHS(r.profitPoM3Trupca, 2)} KM/m³ tr.
                                                    </span>
                                                </td>
                                                <td className="p-3 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                                        r.marzaProc >= 20
                                                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                                                            : r.marzaProc >= 10
                                                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                                                : 'bg-red-500/15 text-red-400 border-red-500/40'
                                                    }`}>
                                                        {formatBrojBHS(r.marzaProc, 1)}%
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="space-y-6">
                    <div className="bg-emerald-950/25 border border-emerald-500/30 p-4 rounded-2xl text-xs text-emerald-200/90 leading-relaxed">
                        <b className="text-emerald-300 uppercase">Proporcionalna MIX analiza dobavljača i klasa:</b> Kada u istoj smjeni/danu režete trupce od više dobavljača i više klasa odjednom, sistem računa tačan <b>volumenski udio svakog dobavljača i klase u dnevnom prorezu</b>, pripisuje srazmjerni izlaz daske i prodajnu vrijednost te ih poredi sa stvarnom nabavnom cijenom (KM/m³ sa prevozom) iz Prijema.
                    </div>

                    {chartDobavljaci.length > 0 && (
                        <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-2xl">
                            <SmartChart
                                chartId="analitika_mix_dobavljaci"
                                title={razloziPoKlasi ? '🌲 Iskorištenost (%) i Marža (%) po Dobavljaču + Klasi Trupca' : '🌲 Iskorištenost (%) i Marža (%) po Dobavljaču Trupaca'}
                                subtitle="Koji dobavljač i koja klasa trupca u mixu daju najbolje iskorištenje i najveću zaradu"
                                data={chartDobavljaci}
                                xKey="naziv"
                                series={[
                                    { key: 'Iskoristenost', name: 'Iskorištenost (Randman)', color: '#10b981', unit: '%' },
                                    { key: 'Marza', name: 'Neto Marža', color: '#3b82f6', unit: '%' },
                                ]}
                                defaultType="bar"
                                unit="%"
                                height={260}
                            />
                        </div>
                    )}

                    <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-xl">
                        <h3 className="text-xs font-black uppercase text-emerald-400 mb-4">
                            🌲 Profitabilnost i Iskorištenost po {razloziPoKlasi ? 'Dobavljaču i Klasi Trupca' : 'Dobavljaču (Šumariji)'} ({aktivnaListaDobavljaca.length})
                        </h3>
                        <div className="overflow-x-auto custom-scrollbar">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-theme-panel text-slate-400 uppercase text-[10px]">
                                    <tr>
                                        <th className="p-3">Dobavljač / Šumarija</th>
                                        <th className="p-3">Klase Trupaca</th>
                                        <th className="p-3 text-right">Prorezano (Ulaz)</th>
                                        <th className="p-3 text-right">Nabavna KM/m³</th>
                                        <th className="p-3 text-right">Izlaz Građe</th>
                                        <th className="p-3 text-center">Iskorištenost</th>
                                        <th className="p-3 text-right">Vrijednost Robe</th>
                                        <th className="p-3 text-right">Neto Profit</th>
                                        <th className="p-3 text-center">Marža</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-theme-border">
                                    {aktivnaListaDobavljaca.length === 0 ? (
                                        <tr>
                                            <td colSpan="9" className="p-8 text-center text-slate-500 italic">
                                                Nema evidentiranog proreza trupaca u odabranom periodu.
                                            </td>
                                        </tr>
                                    ) : (
                                        aktivnaListaDobavljaca.map((r, idx) => (
                                            <tr key={`${r.dobavljac}-${r.klasa}-${idx}`} className="hover:bg-theme-panel/60 transition-colors">
                                                <td className="p-3 font-black text-theme-text">
                                                    {r.dobavljac}
                                                    <span className="block text-[9px] text-theme-muted font-bold">
                                                        {r.brojTrupaca} trupaca • {r.udioUMixuProc > 0 ? `${r.udioUMixuProc}% rezano u MIX-u` : '100% samostalan prorez'}
                                                    </span>
                                                </td>
                                                <td className="p-3 text-[10px] font-black text-amber-400">{r.klasa}</td>
                                                <td className="p-3 text-right font-mono text-slate-300">{formatBrojBHS(r.ulazTrupacaM3, 3)} m³</td>
                                                <td className="p-3 text-right font-mono text-amber-300">{formatBrojBHS(r.nabavnaPoM3, 2)} KM</td>
                                                <td className="p-3 text-right font-mono font-black text-sky-400">{formatBrojBHS(r.izlazGradjeM3, 3)} m³</td>
                                                <td className="p-3 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                                        r.iskoristenostProc >= 60
                                                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                                                            : r.iskoristenostProc >= 48
                                                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                                                : 'bg-red-500/15 text-red-400 border-red-500/40'
                                                    }`}>
                                                        {formatBrojBHS(r.iskoristenostProc, 1)}%
                                                    </span>
                                                </td>
                                                <td className="p-3 text-right font-black text-blue-400">{formatBrojBHS(r.prihodKM, 2)}</td>
                                                <td className={`p-3 text-right font-black ${r.netoProfitKM >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                    {formatBrojBHS(r.netoProfitKM, 2)} KM
                                                    <span className="block text-[9px] text-theme-muted font-mono">
                                                        {formatBrojBHS(r.profitPoM3Trupca, 2)} KM/m³ tr.
                                                    </span>
                                                </td>
                                                <td className="p-3 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                                        r.marzaProc >= 20
                                                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                                                            : r.marzaProc >= 10
                                                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                                                : 'bg-red-500/15 text-red-400 border-red-500/40'
                                                    }`}>
                                                        {formatBrojBHS(r.marzaProc, 1)}%
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

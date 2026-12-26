"use client";
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '../utils/supabaseClient';
import { prikazDatumaBHS, formatBrojBHS } from '../utils/dateHelpers';
import { ocistiTekstDetalja } from '../utils/notificationHelpers';
import { Radio, RefreshCw, Volume2, VolumeX, Package, Truck, FileText, Wrench, DollarSign, AlertTriangle, Users, Clock, Scissors, Layers, Search, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';

const LIVE_TABELE = [
    'trupci',
    'prorez_log',
    'paketi',
    'dnevnik_masine',
    'ponude',
    'radni_nalozi',
    'raspored_proizvodnje',
    'otpremnice',
    'racuni',
    'blagajna',
    'reklamacije',
    'aktivni_radnici',
    'radni_sati',
    'zahtjevi_odsustva',
    'sistem_audit_log',
];

const MODUL_KATEGORIJE = [
    { id: 'SVE', label: 'Sve', ikona: '🌐' },
    { id: 'prijem', label: 'Prijem', ikona: '🌲' },
    { id: 'prorez', label: 'Prorez', ikona: '🪚' },
    { id: 'pilana', label: 'Pilana', ikona: '🪵' },
    { id: 'dorada', label: 'Dorada', ikona: '🔄' },
    { id: 'planiranje', label: 'Planiranje', ikona: '📅' },
    { id: 'ponude', label: 'Ponude', ikona: '📝' },
    { id: 'radni_nalozi', label: 'Radni nalozi', ikona: '⚙️' },
    { id: 'otpremnice', label: 'Otpremnice', ikona: '🚚' },
    { id: 'racuni', label: 'Računi', ikona: '🧾' },
    { id: 'blagajna', label: 'Blagajna', ikona: '💵' },
    { id: 'reklamacije', label: 'Reklamacije', ikona: '⚠️' },
    { id: 'hr', label: 'HR / Kiosk', ikona: '👷' },
];

const BADGE_STYLE = {
    prijem: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
    prorez: 'bg-red-500/15 text-red-400 border-red-500/40',
    pilana: 'bg-green-500/15 text-green-400 border-green-500/40',
    dorada: 'bg-blue-500/15 text-blue-400 border-blue-500/40',
    planiranje: 'bg-amber-500/15 text-amber-400 border-amber-500/40',
    ponude: 'bg-pink-500/15 text-pink-400 border-pink-500/40',
    radni_nalozi: 'bg-purple-500/15 text-purple-400 border-purple-500/40',
    otpremnice: 'bg-orange-500/15 text-orange-400 border-orange-500/40',
    racuni: 'bg-rose-500/15 text-rose-400 border-rose-500/40',
    blagajna: 'bg-teal-500/15 text-teal-400 border-teal-500/40',
    reklamacije: 'bg-red-600/20 text-red-300 border-red-500/50',
    hr: 'bg-sky-500/15 text-sky-400 border-sky-500/40',
    nadzor: 'bg-slate-500/20 text-slate-300 border-slate-500/40',
};

const safeTimeMs = (v1, v2) => {
    for (const v of [v1, v2]) {
        if (!v) continue;
        const d = new Date(v);
        if (!Number.isNaN(d.getTime())) return d.getTime();
    }
    return 0;
};

const fmtVrijeme = (ms) => {
    if (!ms) return '—';
    const d = new Date(ms);
    return `${prikazDatumaBHS(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
};

const otvoriModul = (modul, autoOpenId = '') => {
    if (typeof window === 'undefined' || !modul) return;
    window.dispatchEvent(new CustomEvent('navigacija_na_modul', { detail: { modul, autoOpenId } }));
};

export default function LivePogonPanel({ user, onOpenTrupac = null, onCountsChange = null }) {
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [autoLive, setAutoLive] = useState(true);
    const [soundOn, setSoundOn] = useState(false);
    const [realtimeConnected, setRealtimeConnected] = useState(false);
    const [zadnjeOsvjezenje, setZadnjeOsvjezenje] = useState(null);

    const [filterModul, setFilterModul] = useState('SVE');
    const [filterKorisnik, setFilterKorisnik] = useState('SVI');
    const [search, setSearch] = useState('');
    const [expandedOtp, setExpandedOtp] = useState({});
    const [expandedPaket, setExpandedPaket] = useState({});

    const [raw, setRaw] = useState({
        trupciOtvoreni: [],
        paketiOtvoreni: [],
        aktivniRadnici: [],
        trupciZadnji: [],
        prorezZadnji: [],
        paketiZadnji: [],
        dnevnikZadnji: [],
        ponudeZadnje: [],
        naloziZadnji: [],
        rasporedZadnji: [],
        otpremniceZadnje: [],
        racuniZadnji: [],
        blagajnaZadnja: [],
        reklamacijeZadnje: [],
        radniSatiZadnji: [],
        odsustvaZadnja: [],
        auditZadnji: [],
    });

    const [newKeys, setNewKeys] = useState(() => new Set());
    const seenKeysRef = useRef(new Set());
    const initialDoneRef = useRef(false);
    const debounceRef = useRef(null);
    const soundOnRef = useRef(soundOn);
    soundOnRef.current = soundOn;

    const pingSound = useCallback(() => {
        if (!soundOnRef.current || typeof window === 'undefined') return;
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 660;
            gain.gain.value = 0.04;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } catch (e) {}
    }, []);

    const ucitajSveLive = useCallback(async (silent = false) => {
        if (!silent) setRefreshing(true);
        try {
            const safe = async (promise) => {
                try {
                    const { data, error } = await promise;
                    if (error) return [];
                    return Array.isArray(data) ? data : [];
                } catch {
                    return [];
                }
            };

            const [
                trupciOtvoreni,
                paketiOtvoreni,
                aktivniRadnici,
                trupciZadnji,
                prorezZadnji,
                paketiZadnji,
                dnevnikZadnji,
                ponudeZadnje,
                naloziZadnji,
                rasporedZadnji,
                otpremniceZadnje,
                racuniZadnji,
                blagajnaZadnja,
                reklamacijeZadnje,
                radniSatiZadnji,
                odsustvaZadnja,
                auditZadnji,
            ] = await Promise.all([
                safe(supabase.from('trupci').select('*').eq('zakljucen_prijem', false).order('created_at', { ascending: false }).limit(500)),
                safe(supabase.from('paketi').select('*').is('closed_at', null).is('otpremnica_id', null).order('created_at', { ascending: false }).limit(200)),
                safe(supabase.from('aktivni_radnici').select('*').is('vrijeme_odjave', null).order('vrijeme_prijave', { ascending: false }).limit(100)),
                safe(supabase.from('trupci').select('*').order('created_at', { ascending: false }).limit(30)),
                safe(supabase.from('prorez_log').select('*').order('created_at', { ascending: false }).limit(30)),
                safe(supabase.from('paketi').select('*').order('created_at', { ascending: false }).limit(30)),
                safe(supabase.from('dnevnik_masine').select('*').order('created_at', { ascending: false }).limit(20)),
                safe(supabase.from('ponude').select('id, kupac_naziv, datum, ukupno_sa_pdv, valuta, status, snimio_korisnik, rn_modifikovan').order('datum', { ascending: false }).limit(25)),
                safe(supabase.from('radni_nalozi').select('id, kupac_naziv, broj_ponude, datum, status, tip_naloga, modifikovan, snimio_korisnik').order('datum', { ascending: false }).limit(25)),
                safe(supabase.from('raspored_proizvodnje').select('*').order('created_at', { ascending: false }).limit(25)),
                safe(supabase.from('otpremnice').select('id, broj_veze, kupac_naziv, datum, status, vozac, registracija, snimio_korisnik').order('datum', { ascending: false }).limit(25)),
                safe(supabase.from('racuni').select('id, broj_veze, kupac_naziv, datum, ukupno_sa_pdv, valuta, status, nacin_placanja, snimio_korisnik').order('datum', { ascending: false }).limit(25)),
                safe(supabase.from('blagajna').select('*').order('created_at', { ascending: false }).limit(25)),
                safe(supabase.from('reklamacije').select('*').order('created_at', { ascending: false }).limit(20)),
                safe(supabase.from('radni_sati').select('*').order('created_at', { ascending: false }).limit(20)),
                safe(supabase.from('zahtjevi_odsustva').select('*').order('created_at', { ascending: false }).limit(15)),
                safe(supabase.from('sistem_audit_log').select('*').order('vrijeme', { ascending: false }).limit(40)),
            ]);

            setRaw({
                trupciOtvoreni,
                paketiOtvoreni,
                aktivniRadnici,
                trupciZadnji,
                prorezZadnji,
                paketiZadnji,
                dnevnikZadnji,
                ponudeZadnje,
                naloziZadnji,
                rasporedZadnji,
                otpremniceZadnje,
                racuniZadnji,
                blagajnaZadnja,
                reklamacijeZadnje,
                radniSatiZadnji,
                odsustvaZadnja,
                auditZadnji,
            });
            setZadnjeOsvjezenje(new Date());

            if (typeof onCountsChange === 'function') {
                const otpSet = new Set(trupciOtvoreni.map((t) => t.otpremnica_broj || 'BEZ_BROJA'));
                const pkSet = new Set(paketiOtvoreni.map((p) => p.paket_id || p.id));
                onCountsChange({
                    otvoreneOtpremnice: otpSet.size,
                    otvoreniTrupci: trupciOtvoreni.length,
                    otvoreniPaketi: pkSet.size,
                    aktivniRadnici: aktivniRadnici.length,
                });
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [onCountsChange]);

    const scheduleRefresh = useCallback(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => ucitajSveLive(true), 350);
    }, [ucitajSveLive]);

    useEffect(() => {
        ucitajSveLive(false);

        const ch = supabase.channel(`superadmin_live_pogon_${Math.random().toString(36).slice(2)}`);
        LIVE_TABELE.forEach((tbl) => {
            ch.on('postgres_changes', { event: '*', schema: 'public', table: tbl }, () => {
                scheduleRefresh();
            });
        });
        ch.subscribe((status) => {
            setRealtimeConnected(status === 'SUBSCRIBED');
        });

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            supabase.removeChannel(ch);
        };
    }, [ucitajSveLive, scheduleRefresh]);

    // Pouzdani fallback polling svake 4 sekunde dok je LIVE uključen (garantuje uživo osvježavanje i za tabele koje nemaju uključenu Supabase publikaciju!)
    useEffect(() => {
        if (!autoLive) return;
        const iv = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            ucitajSveLive(true);
        }, 4000);
        return () => clearInterval(iv);
    }, [autoLive, ucitajSveLive]);

    // Grupisanje otvorenih (nezaključenih) prijemnih otpremnica trupaca
    const otvoreneOtpremniceTrupaca = useMemo(() => {
        const mapa = new Map();
        (raw.trupciOtvoreni || []).forEach((t) => {
            const key = `${t.otpremnica_broj || 'BEZ_BROJA'}__${t.sumarija || ''}`;
            if (!mapa.has(key)) {
                mapa.set(key, {
                    key,
                    otpremnica_broj: t.otpremnica_broj || 'Bez broja',
                    sumarija: t.sumarija || '—',
                    podruznica: t.podruznica || '',
                    prevoznik: t.prevoznik || '',
                    odjel: t.odjel || '',
                    snimio_korisnik: t.snimio_korisnik || 'Nepoznat',
                    datum_prijema: t.datum_prijema || '',
                    trupci: [],
                    ukupnoM3: 0,
                    ukupnoKM: 0,
                    zadnjiUnosMs: 0,
                });
            }
            const g = mapa.get(key);
            g.trupci.push(t);
            g.ukupnoM3 += parseFloat(t.kontrolna_zapremina || t.zapremina || 0) || 0;
            g.ukupnoKM += parseFloat(t.nabavna_vrijednost || 0) || 0;
            const ms = safeTimeMs(t.created_at, t.datum_prijema);
            if (ms > g.zadnjiUnosMs) {
                g.zadnjiUnosMs = ms;
                if (t.snimio_korisnik) g.snimio_korisnik = t.snimio_korisnik;
            }
        });
        return Array.from(mapa.values()).sort((a, b) => b.zadnjiUnosMs - a.zadnjiUnosMs);
    }, [raw.trupciOtvoreni]);

    // Grupisanje otvorenih (nezaključenih) paketa u pogonu
    const otvoreniPaketiGrupe = useMemo(() => {
        const mapa = new Map();
        (raw.paketiOtvoreni || []).forEach((p) => {
            if (String(p.status || '').toUpperCase() === 'POTROŠENO_U_DORADI') return;
            const pid = p.paket_id || `RED-${p.id}`;
            if (!mapa.has(pid)) {
                mapa.set(pid, {
                    paket_id: pid,
                    masina: p.masina || '—',
                    broj_veze: p.broj_veze || p.rn_id || '',
                    snimio_korisnik: p.snimio_korisnik || 'Nepoznat',
                    brentista: p.brentista || '',
                    redovi: [],
                    ukupnoM3: 0,
                    zadnjiUnosMs: 0,
                });
            }
            const g = mapa.get(pid);
            g.redovi.push(p);
            g.ukupnoM3 += parseFloat(p.kolicina_final || 0) || 0;
            const ms = safeTimeMs(p.created_at, p.datum_yyyy_mm || p.datum);
            if (ms > g.zadnjiUnosMs) g.zadnjiUnosMs = ms;
        });
        return Array.from(mapa.values()).sort((a, b) => b.zadnjiUnosMs - a.zadnjiUnosMs);
    }, [raw.paketiOtvoreni]);

    // Jedinstveni Live Feed kroz SVE module
    const sviDogadjaji = useMemo(() => {
        const list = [];

        raw.trupciZadnji.forEach((t) => {
            const vol = parseFloat(t.kontrolna_zapremina || t.zapremina || 0) || 0;
            const jeOtvoren = t.zakljucen_prijem === false;
            list.push({
                key: `tr_${t.id}_${t.zakljucen_prijem ? 1 : 0}_${t.status}`,
                modul: 'prijem',
                modulNaziv: 'Prijem Trupaca',
                ikona: '🌲',
                naslov: `Trupac ${t.id} ${jeOtvoren ? '• ⏳ U TOKU PRIJEMA (nije zaključeno)' : `• ${t.status || 'na_lageru'}`}`,
                opis: `Otpremnica: ${t.otpremnica_broj || '—'} | ${t.sumarija || '—'} | ${t.vrsta || ''} kl. ${t.klasa || ''} | ${t.kontrolna_duzina || t.duzina}m × Ø${t.kontrolni_promjer || t.promjer}cm (${formatBrojBHS(vol, 3)} m³)`,
                korisnik: t.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(t.created_at, t.datum_prijema),
                akcijaKlik: () => onOpenTrupac ? onOpenTrupac(t) : otvoriModul('lager'),
                jeNacrt: jeOtvoren,
                autoOpenId: t.id,
            });
        });

        raw.prorezZadnji.forEach((l) => {
            list.push({
                key: `pr_${l.id}`,
                modul: 'prorez',
                modulNaziv: 'Prorez',
                ikona: '🪚',
                naslov: `Prorezan trupac ${l.trupac_id} (${formatBrojBHS(parseFloat(l.zapremina || 0), 3)} m³)`,
                opis: `Mašina: ${l.masina || '—'} | Brentista: ${l.brentista || '—'} | Viljuškar: ${l.viljuskarista || '—'}`,
                korisnik: l.snimio_korisnik || l.brentista || 'Nepoznat',
                ts: safeTimeMs(l.created_at, l.datum),
                akcijaKlik: () => otvoriModul('prorez'),
            });
        });

        raw.paketiZadnji.forEach((p) => {
            const jeDor = Boolean(p.ai_sirovina_ids && (Array.isArray(p.ai_sirovina_ids) ? p.ai_sirovina_ids.length > 0 : String(p.ai_sirovina_ids).length > 2));
            const jeOtvoren = !p.closed_at && !p.otpremnica_id;
            list.push({
                key: `pk_${p.id}_${p.closed_at ? 1 : 0}_${p.status || ''}`,
                modul: jeDor ? 'dorada' : 'pilana',
                modulNaziv: jeDor ? 'Dorada' : 'Pilana',
                ikona: jeDor ? '🔄' : '🪵',
                naslov: `Paket ${p.paket_id || p.id} ${jeOtvoren ? '• ⏳ OTVOREN (U izradi)' : p.status === 'POTROŠENO_U_DORADI' ? '• POTROŠENO U DORADI' : '• ZAKLJUČEN'}`,
                opis: `${p.naziv_proizvoda || 'Artikal'} (${p.debljina}×${p.sirina}×${p.duzina} cm) | ${formatBrojBHS(parseFloat(p.kolicina_ulaz || 0), 2)} ${p.jm || 'kom'} (${formatBrojBHS(parseFloat(p.kolicina_final || 0), 3)} m³) | Mašina: ${p.masina || '—'}`,
                korisnik: p.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(p.created_at, p.datum_yyyy_mm || p.datum),
                akcijaKlik: () => otvoriModul('lager'),
                jeNacrt: jeOtvoren,
            });
        });

        raw.dnevnikZadnji.forEach((d) => {
            const m = String(d.modul || '').toLowerCase();
            list.push({
                key: `dm_${d.id}`,
                modul: m.includes('dorad') ? 'dorada' : 'prorez',
                modulNaziv: `Dnevnik (${d.masina || 'Mašina'})`,
                ikona: '🛠️',
                naslov: `Zapis rada/zastoja • ${d.masina || '—'} (${d.zastoj_min || 0} min zastoja)`,
                opis: `${d.vrijeme_od || ''}–${d.vrijeme_do || ''} | ${d.napomena || 'Bez napomene'}`,
                korisnik: d.snimio || 'Nepoznat',
                ts: safeTimeMs(d.created_at, d.datum),
                akcijaKlik: () => otvoriModul(m.includes('dorad') ? 'dorada' : 'prorez'),
            });
        });

        raw.rasporedZadnji.forEach((r) => {
            list.push({
                key: `rp_${r.id}_${r.status}`,
                modul: 'planiranje',
                modulNaziv: 'Planiranje',
                ikona: '📅',
                naslov: `Plan za ${prikazDatumaBHS(r.datum_plana)} • ${r.masina || '—'} (${r.status || 'ZAKAZANO'})`,
                opis: `RN: ${r.rn_id || '—'} | ${r.proizvod_naziv || ''} | Plan: ${formatBrojBHS(parseFloat(r.planirano_m3 || 0), 3)} m³`,
                korisnik: r.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(r.created_at, r.datum_plana),
                akcijaKlik: () => otvoriModul('planiranje'),
            });
        });

        raw.ponudeZadnje.forEach((p) => {
            list.push({
                key: `pon_${p.id}_${p.status}_${p.rn_modifikovan ? 1 : 0}`,
                modul: 'ponude',
                modulNaziv: 'Ponude',
                ikona: '📝',
                naslov: `Ponuda ${p.id} • ${p.status || ''}${p.rn_modifikovan ? ' ⚠️ RN IZMJENJEN' : ''}`,
                opis: `Kupac: ${p.kupac_naziv || '—'} | Iznos: ${formatBrojBHS(parseFloat(p.ukupno_sa_pdv || 0), 2)} ${p.valuta || 'KM'}`,
                korisnik: p.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(p.datum),
                akcijaKlik: () => otvoriModul('ponude', p.id),
            });
        });

        raw.naloziZadnji.forEach((n) => {
            list.push({
                key: `rn_${n.id}_${n.status}_${n.modifikovan ? 1 : 0}`,
                modul: 'radni_nalozi',
                modulNaziv: 'Radni Nalozi',
                ikona: '⚙️',
                naslov: `Nalog ${n.id} (${n.tip_naloga || 'OBIČNI'}) • ${n.status || ''}${n.modifikovan ? ' ⚠️ MODIFIKOVAN' : ''}`,
                opis: `Kupac: ${n.kupac_naziv || '—'}${n.broj_ponude ? ` | Ponuda: ${n.broj_ponude}` : ''}`,
                korisnik: n.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(n.datum),
                akcijaKlik: () => otvoriModul('radni_nalozi', n.id),
            });
        });

        raw.otpremniceZadnje.forEach((o) => {
            list.push({
                key: `otp_${o.id}_${o.status}`,
                modul: 'otpremnice',
                modulNaziv: 'Otpremnice',
                ikona: '🚚',
                naslov: `Otpremnica ${o.id} • ${o.status || ''}`,
                opis: `Kupac: ${o.kupac_naziv || '—'}${o.vozac ? ` | Vozač: ${o.vozac}` : ''}${o.registracija ? ` (${o.registracija})` : ''}`,
                korisnik: o.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(o.datum),
                akcijaKlik: () => otvoriModul('otpremnice', o.id),
            });
        });

        raw.racuniZadnji.forEach((r) => {
            list.push({
                key: `rac_${r.id}_${r.status}`,
                modul: 'racuni',
                modulNaziv: 'Računi',
                ikona: '🧾',
                naslov: `Račun ${r.id} • ${r.status || ''}`,
                opis: `Kupac: ${r.kupac_naziv || '—'} | ${formatBrojBHS(parseFloat(r.ukupno_sa_pdv || 0), 2)} ${r.valuta || 'KM'} (${r.nacin_placanja || ''})`,
                korisnik: r.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(r.datum),
                akcijaKlik: () => otvoriModul('racuni', r.id),
            });
        });

        raw.blagajnaZadnja.forEach((b) => {
            list.push({
                key: `bl_${b.id}`,
                modul: 'blagajna',
                modulNaziv: 'Blagajna',
                ikona: '💵',
                naslov: `${b.tip === 'ULAZ' ? '+ ULAZ' : '- IZLAZ'} • ${b.kategorija || ''} (${formatBrojBHS(parseFloat(b.iznos || 0), 2)} KM)`,
                opis: b.opis || '—',
                korisnik: b.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(b.created_at, b.datum),
                akcijaKlik: () => otvoriModul('blagajna'),
            });
        });

        raw.reklamacijeZadnje.forEach((rk) => {
            list.push({
                key: `rk_${rk.id}_${rk.status}`,
                modul: 'reklamacije',
                modulNaziv: 'Reklamacije',
                ikona: '⚠️',
                naslov: `Reklamacija • ${rk.paket_id || rk.broj_otpremnice || ''} (${rk.status || ''})`,
                opis: `Kupac: ${rk.kupac_naziv || '—'} | ${rk.razlog || ''}`,
                korisnik: rk.snimio_korisnik || 'Nepoznat',
                ts: safeTimeMs(rk.created_at),
                akcijaKlik: () => otvoriModul('reklamacije'),
            });
        });

        raw.radniSatiZadnji.forEach((rs) => {
            list.push({
                key: `rs_${rs.id}_${rs.vrijeme_odjave ? 1 : 0}`,
                modul: 'hr',
                modulNaziv: 'HR / Kiosk',
                ikona: '🕒',
                naslov: `${rs.radnik_ime || 'Radnik'} • ${rs.vrijeme_odjave ? 'Odjava sa posla' : 'Prijava na rad'}`,
                opis: `Datum: ${prikazDatumaBHS(rs.datum)} | Obračunato: ${formatBrojBHS(parseFloat(rs.obracunato_sati || 0), 2)} h`,
                korisnik: rs.radnik_ime || 'Kiosk',
                ts: safeTimeMs(rs.created_at, rs.datum),
                akcijaKlik: () => otvoriModul('hr'),
            });
        });

        raw.odsustvaZadnja.forEach((oz) => {
            list.push({
                key: `oz_${oz.id}_${oz.status}`,
                modul: 'hr',
                modulNaziv: 'HR Odsustva',
                ikona: '🏖️',
                naslov: `${oz.tip_odsustva || 'ODSUSTVO'} • ${oz.status || ''}`,
                opis: `${oz.radnik_ime || ''} (${prikazDatumaBHS(oz.datum_od)} – ${prikazDatumaBHS(oz.datum_do)}, ${oz.broj_radnih_dana || 0} dana)`,
                korisnik: oz.radnik_ime || 'HR',
                ts: safeTimeMs(oz.created_at, oz.datum_od),
                akcijaKlik: () => otvoriModul('hr'),
            });
        });

        raw.auditZadnji.forEach((a) => {
            if (['PRIJEM', 'PROREZ'].includes(a.akcija)) return;
            list.push({
                key: `au_${a.id}`,
                modul: 'nadzor',
                modulNaziv: `Audit • ${a.nivo_alarma || 'INFO'}`,
                ikona: a.nivo_alarma === 'CRVENO' ? '🚨' : a.nivo_alarma === 'ŽUTO' ? '⚡' : '📌',
                naslov: a.akcija || 'Događaj',
                opis: ocistiTekstDetalja(a.detalji || ''),
                korisnik: a.korisnik || 'Sistem',
                ts: safeTimeMs(a.vrijeme, a.created_at),
                jeAlarm: a.nivo_alarma === 'CRVENO' || a.nivo_alarma === 'ŽUTO',
            });
        });

        return list.sort((a, b) => b.ts - a.ts);
    }, [raw, onOpenTrupac]);

    // Označi potpuno nove događaje koji su stigli dok Superadmin gleda ekran
    useEffect(() => {
        if (loading) return;
        const currKeys = sviDogadjaji.map((d) => d.key);
        if (!initialDoneRef.current) {
            currKeys.forEach((k) => seenKeysRef.current.add(k));
            initialDoneRef.current = true;
            return;
        }
        const arrived = currKeys.filter((k) => !seenKeysRef.current.has(k));
        if (arrived.length > 0) {
            arrived.forEach((k) => seenKeysRef.current.add(k));
            setNewKeys((prev) => {
                const next = new Set(prev);
                arrived.forEach((k) => next.add(k));
                return next;
            });
            pingSound();
            const first = sviDogadjaji.find((d) => d.key === arrived[0]);
            if (first) {
                toast.info(`LIVE: ${first.modulNaziv} — ${first.naslov}`);
            }
            setTimeout(() => {
                setNewKeys((prev) => {
                    const next = new Set(prev);
                    arrived.forEach((k) => next.delete(k));
                    return next;
                });
            }, 8000);
        }
    }, [sviDogadjaji, loading, pingSound]);

    const sviOperateri = useMemo(() => {
        const s = new Set();
        sviDogadjaji.forEach((d) => { if (d.korisnik && d.korisnik !== 'Sistem') s.add(d.korisnik); });
        return Array.from(s).sort();
    }, [sviDogadjaji]);

    const filtriraniDogadjaji = useMemo(() => {
        const q = search.trim().toLowerCase();
        return sviDogadjaji.filter((d) => {
            if (filterModul !== 'SVE' && d.modul !== filterModul) return false;
            if (filterKorisnik !== 'SVI' && d.korisnik !== filterKorisnik) return false;
            if (q && !`${d.modulNaziv} ${d.naslov} ${d.opis} ${d.korisnik}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [sviDogadjaji, filterModul, filterKorisnik, search]);

    const ukupnoOtvorenoTrupacaM3 = otvoreneOtpremniceTrupaca.reduce((s, o) => s + o.ukupnoM3, 0);
    const ukupnoOtvorenoPaketaM3 = otvoreniPaketiGrupe.reduce((s, p) => s + p.ukupnoM3, 0);

    return (
        <div data-testid="superadmin-live-pogon" className="space-y-6 animate-in fade-in">
            {/* LIVE KONTROLNA TRAKA */}
            <div className="bg-theme-card border-2 border-emerald-500/40 rounded-[2rem] p-5 shadow-2xl flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div className="flex items-center gap-3.5">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center border-2 ${autoLive ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400 animate-pulse' : 'bg-theme-panel border-theme-border text-theme-muted'}`}>
                        <Radio size={24} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-black uppercase tracking-widest text-theme-text">
                                Live Pogon & Nadzor Svih Modula
                            </h3>
                            <span className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${autoLive ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' : 'bg-slate-700 text-slate-300 border-slate-600'}`}>
                                {autoLive ? (realtimeConnected ? '● LIVE (Realtime + 4s Sync)' : '● LIVE (4s Sync)') : '○ Pauzirano'}
                            </span>
                        </div>
                        <p className="text-[11px] text-theme-muted font-bold mt-0.5">
                            Pratite unos trupaca <b className="text-amber-400">prije zaključivanja otpremnice</b>, otvorene pakete u pogonu i svaku akciju operatera u realnom vremenu.
                            {zadnjeOsvjezenje && (
                                <span className="ml-2 text-emerald-400 font-mono">
                                    Zadnje: {zadnjeOsvjezenje.toLocaleTimeString('de-DE')}
                                </span>
                            )}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => setAutoLive((v) => !v)}
                        className={`px-3.5 py-2.5 rounded-xl text-[10px] font-black uppercase border transition-all ${autoLive ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-theme-panel text-theme-muted border-theme-border hover:text-theme-text'}`}
                    >
                        {autoLive ? '⏸ Pauziraj' : '▶ Pokreni LIVE'}
                    </button>
                    <button
                        type="button"
                        onClick={() => setSoundOn((v) => !v)}
                        className={`px-3.5 py-2.5 rounded-xl text-[10px] font-black uppercase border flex items-center gap-1.5 transition-all ${soundOn ? 'bg-blue-600 text-white border-blue-500' : 'bg-theme-panel text-theme-muted border-theme-border hover:text-theme-text'}`}
                        title="Zvučni signal na novi live zapis"
                    >
                        {soundOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
                        {soundOn ? 'Zvuk ON' : 'Tiho'}
                    </button>
                    <button
                        type="button"
                        onClick={() => ucitajSveLive(false)}
                        disabled={refreshing}
                        className="px-3.5 py-2.5 rounded-xl text-[10px] font-black uppercase bg-theme-panel hover:bg-theme-accent hover:text-white border border-theme-border text-theme-text flex items-center gap-1.5 transition-all"
                    >
                        <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                        Osvježi
                    </button>
                </div>
            </div>

            {/* 4 LIVE KPI KARTICE */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className={`p-4 rounded-2xl border-2 shadow-lg transition-all ${otvoreneOtpremniceTrupaca.length > 0 ? 'bg-amber-950/25 border-amber-500/60' : 'bg-theme-card border-theme-border'}`}>
                    <span className="text-[9px] font-black uppercase tracking-wider text-amber-400 block">📥 Otpremnice u toku prijema</span>
                    <div className="flex items-baseline justify-between mt-1.5">
                        <span className="text-3xl font-black text-theme-text">{otvoreneOtpremniceTrupaca.length}</span>
                        <span className="text-[11px] font-mono font-black text-amber-400">
                            {raw.trupciOtvoreni.length} kom / {formatBrojBHS(ukupnoOtvorenoTrupacaM3, 3)} m³
                        </span>
                    </div>
                </div>
                <div className={`p-4 rounded-2xl border-2 shadow-lg transition-all ${otvoreniPaketiGrupe.length > 0 ? 'bg-blue-950/25 border-blue-500/60' : 'bg-theme-card border-theme-border'}`}>
                    <span className="text-[9px] font-black uppercase tracking-wider text-blue-400 block">📦 Otvoreni paketi u izradi</span>
                    <div className="flex items-baseline justify-between mt-1.5">
                        <span className="text-3xl font-black text-theme-text">{otvoreniPaketiGrupe.length}</span>
                        <span className="text-[11px] font-mono font-black text-blue-400">
                            {formatBrojBHS(ukupnoOtvorenoPaketaM3, 3)} m³
                        </span>
                    </div>
                </div>
                <div className="p-4 rounded-2xl border-2 bg-theme-card border-emerald-500/40 shadow-lg">
                    <span className="text-[9px] font-black uppercase tracking-wider text-emerald-400 block">👷 Aktivni radnici u pogonu</span>
                    <div className="flex items-baseline justify-between mt-1.5">
                        <span className="text-3xl font-black text-theme-text">{raw.aktivniRadnici.length}</span>
                        <span className="text-[10px] font-bold text-theme-muted">Prijavljeni sad</span>
                    </div>
                </div>
                <div className="p-4 rounded-2xl border-2 bg-theme-card border-purple-500/40 shadow-lg">
                    <span className="text-[9px] font-black uppercase tracking-wider text-purple-400 block">⚡ Live aktivnosti u streamu</span>
                    <div className="flex items-baseline justify-between mt-1.5">
                        <span className="text-3xl font-black text-theme-text">{sviDogadjaji.length}</span>
                        <span className="text-[10px] font-bold text-theme-muted">Svih 13 modula</span>
                    </div>
                </div>
            </div>

            {/* SEKCIJA A: NEZAKLJUČANI PRIJEMI TRUPACA (PRIJE NEGO OPERATER ZAKLJUČI!) */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="bg-theme-card border border-amber-500/40 rounded-[2rem] p-5 shadow-xl space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-theme-border pb-3">
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                            <Truck size={15} />
                            Prijem Trupaca U Toku (Nezaključeno)
                        </h4>
                        <button
                            type="button"
                            onClick={() => otvoriModul('lager')}
                            className="text-[9px] font-black uppercase text-theme-muted hover:text-theme-accent flex items-center gap-1"
                        >
                            Otvori Lager <ExternalLink size={11} />
                        </button>
                    </div>
                    {otvoreneOtpremniceTrupaca.length === 0 ? (
                        <div className="py-10 text-center text-xs text-theme-muted italic">
                            Trenutno nijedan operater nema nezaključenu otpremnicu trupaca na Prijemu.
                        </div>
                    ) : (
                        <div className="space-y-2.5 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
                            {otvoreneOtpremniceTrupaca.map((otp) => {
                                const isOpen = !!expandedOtp[otp.key];
                                return (
                                    <div key={otp.key} className="rounded-2xl border border-amber-500/40 bg-amber-950/15 overflow-hidden">
                                        <button
                                            type="button"
                                            onClick={() => setExpandedOtp((prev) => ({ ...prev, [otp.key]: !prev[otp.key] }))}
                                            className="w-full p-3.5 text-left flex items-center justify-between gap-3 hover:bg-amber-950/25 transition-colors"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500 text-black animate-pulse">
                                                        U TOKU
                                                    </span>
                                                    <span className="font-mono font-black text-sm text-theme-text">{otp.otpremnica_broj}</span>
                                                    <span className="text-[10px] font-bold text-theme-muted">• {otp.sumarija}{otp.podruznica ? ` (${otp.podruznica})` : ''}</span>
                                                </div>
                                                <p className="text-[10px] text-theme-muted font-bold mt-1">
                                                    👤 Operater: <span className="text-amber-300">{otp.snimio_korisnik}</span>
                                                    {otp.prevoznik ? ` • Prevoznik: ${otp.prevoznik}` : ''}
                                                    {otp.zadnjiUnosMs ? ` • Zadnji unos: ${fmtVrijeme(otp.zadnjiUnosMs)}` : ''}
                                                </p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="text-sm font-black font-mono text-emerald-400">{formatBrojBHS(otp.ukupnoM3, 3)} m³</p>
                                                <p className="text-[10px] font-bold text-theme-muted">{otp.trupci.length} kom {isOpen ? '▲' : '▼'}</p>
                                            </div>
                                        </button>
                                        {isOpen && (
                                            <div className="border-t border-amber-500/20 bg-theme-panel/60 p-2.5 space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
                                                {otp.trupci.map((t) => (
                                                    <div
                                                        key={t.id}
                                                        onClick={() => onOpenTrupac && onOpenTrupac(t)}
                                                        className={`p-2 rounded-xl bg-theme-card border border-theme-border flex items-center justify-between gap-2 text-[11px] ${onOpenTrupac ? 'cursor-pointer hover:border-amber-400' : ''}`}
                                                    >
                                                        <div className="min-w-0 truncate">
                                                            <span className="font-mono font-black text-amber-400">{t.id}</span>
                                                            {t.broj_plocice && <span className="ml-1.5 text-[10px] text-theme-muted">Pl: {t.broj_plocice}</span>}
                                                            <span className="ml-2 font-bold text-theme-text">{t.vrsta} kl.{t.klasa}</span>
                                                            <span className="ml-2 text-theme-muted">{t.kontrolna_duzina || t.duzina}m × Ø{t.kontrolni_promjer || t.promjer}cm</span>
                                                        </div>
                                                        <span className="font-mono font-black text-emerald-400 shrink-0">
                                                            {formatBrojBHS(parseFloat(t.kontrolna_zapremina || t.zapremina || 0), 3)} m³
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* OTVORENI PAKETI U IZRADI (PILANA / DORADA) */}
                <div className="bg-theme-card border border-blue-500/40 rounded-[2rem] p-5 shadow-xl space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-theme-border pb-3">
                        <h4 className="text-xs font-black uppercase tracking-wider text-blue-400 flex items-center gap-2">
                            <Package size={15} />
                            Otvoreni Paketi u Izradi (Prije Zaključivanja)
                        </h4>
                        <button
                            type="button"
                            onClick={() => otvoriModul('lager')}
                            className="text-[9px] font-black uppercase text-theme-muted hover:text-theme-accent flex items-center gap-1"
                        >
                            Otvori Lager <ExternalLink size={11} />
                        </button>
                    </div>
                    {otvoreniPaketiGrupe.length === 0 ? (
                        <div className="py-10 text-center text-xs text-theme-muted italic">
                            Trenutno nema otvorenih nezaključenih paketa na Pilani ili Doradi.
                        </div>
                    ) : (
                        <div className="space-y-2.5 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
                            {otvoreniPaketiGrupe.map((pk) => {
                                const isOpen = !!expandedPaket[pk.paket_id];
                                return (
                                    <div key={pk.paket_id} className="rounded-2xl border border-blue-500/40 bg-blue-950/15 overflow-hidden">
                                        <button
                                            type="button"
                                            onClick={() => setExpandedPaket((prev) => ({ ...prev, [pk.paket_id]: !prev[pk.paket_id] }))}
                                            className="w-full p-3.5 text-left flex items-center justify-between gap-3 hover:bg-blue-950/25 transition-colors"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-500 text-white">OTVOREN</span>
                                                    <span className="font-mono font-black text-sm text-theme-text">{pk.paket_id}</span>
                                                    <span className="text-[10px] font-bold text-theme-muted">• {pk.masina}</span>
                                                </div>
                                                <p className="text-[10px] text-theme-muted font-bold mt-1">
                                                    👤 {pk.snimio_korisnik}{pk.broj_veze ? ` • RN: ${pk.broj_veze}` : ''}
                                                    {pk.zadnjiUnosMs ? ` • Zadnji red: ${fmtVrijeme(pk.zadnjiUnosMs)}` : ''}
                                                </p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="text-sm font-black font-mono text-emerald-400">{formatBrojBHS(pk.ukupnoM3, 3)} m³</p>
                                                <p className="text-[10px] font-bold text-theme-muted">{pk.redovi.length} red. {isOpen ? '▲' : '▼'}</p>
                                            </div>
                                        </button>
                                        {isOpen && (
                                            <div className="border-t border-blue-500/20 bg-theme-panel/60 p-2.5 space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
                                                {pk.redovi.map((r) => (
                                                    <div key={r.id} className="p-2 rounded-xl bg-theme-card border border-theme-border flex items-center justify-between gap-2 text-[11px]">
                                                        <span className="truncate font-bold text-theme-text">{r.naziv_proizvoda} ({r.debljina}×{r.sirina}×{r.duzina} cm)</span>
                                                        <span className="font-mono font-black text-blue-300 shrink-0">{formatBrojBHS(parseFloat(r.kolicina_ulaz || 0), 1)} {r.jm || 'kom'} / {formatBrojBHS(parseFloat(r.kolicina_final || 0), 3)} m³</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* AKTIVNI RADNICI U POGONU */}
            {raw.aktivniRadnici.length > 0 && (
                <div className="bg-theme-card border border-emerald-500/30 rounded-2xl p-4 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase text-emerald-400 mr-2 flex items-center gap-1.5">
                        <Users size={13} /> Trenutno na mašinama:
                    </span>
                    {raw.aktivniRadnici.map((ar) => (
                        <span key={ar.id} className="px-2.5 py-1 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-[10px] font-black text-theme-text">
                            👷 {ar.radnik_ime} <span className="text-emerald-400">• {ar.masina_naziv || 'Pogon'}</span>
                        </span>
                    ))}
                </div>
            )}

            {/* SEKCIJA B: LIVE FEED KROZ SVE MODULE */}
            <div className="bg-theme-card border border-theme-border rounded-[2rem] p-5 shadow-2xl space-y-4">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 border-b border-theme-border pb-4">
                    <div>
                        <h4 className="text-xs sm:text-sm font-black uppercase tracking-widest text-theme-text flex items-center gap-2">
                            <Layers size={16} className="text-theme-accent" />
                            Hronološki Live Tok Svih Modula ({filtriraniDogadjaji.length})
                        </h4>
                        <p className="text-[10px] text-theme-muted font-bold mt-0.5">
                            Svaki novi unos iz bilo kojeg modula automatski iskače na vrh liste i nakratko zasvijetli zelenom oznakom NOVO.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                        <div className="relative flex-1 sm:w-56">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Pretraži ID, kupca, opis..."
                                className="w-full pl-8 pr-3 py-2 rounded-xl bg-theme-panel border border-theme-border text-xs font-bold text-theme-text outline-none focus:border-theme-accent"
                            />
                        </div>
                        <select
                            value={filterKorisnik}
                            onChange={(e) => setFilterKorisnik(e.target.value)}
                            className="py-2 px-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none cursor-pointer"
                        >
                            <option value="SVI">Svi operateri</option>
                            {sviOperateri.map((op) => (
                                <option key={op} value={op}>{op}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* FILTER ČIPOVI PO MODULIMA */}
                <div className="flex flex-wrap gap-1.5">
                    {MODUL_KATEGORIJE.map((cat) => {
                        const cnt = cat.id === 'SVE' ? sviDogadjaji.length : sviDogadjaji.filter((d) => d.modul === cat.id).length;
                        const active = filterModul === cat.id;
                        return (
                            <button
                                key={cat.id}
                                type="button"
                                onClick={() => setFilterModul(cat.id)}
                                className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase border transition-all flex items-center gap-1.5 ${
                                    active
                                        ? 'bg-theme-accent text-white border-theme-accent shadow-md'
                                        : 'bg-theme-panel text-theme-muted border-theme-border hover:text-theme-text'
                                }`}
                            >
                                <span>{cat.ikona}</span>
                                <span>{cat.label}</span>
                                <span className={`text-[9px] px-1.5 py-0.2 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-theme-card text-theme-muted'}`}>{cnt}</span>
                            </button>
                        );
                    })}
                </div>

                {/* LISTA LIVE DOGAĐAJA */}
                {loading ? (
                    <div className="py-16 text-center text-xs font-black uppercase text-theme-accent animate-pulse">Učitavam live stream svih modula...</div>
                ) : filtriraniDogadjaji.length === 0 ? (
                    <div className="py-16 text-center text-xs text-theme-muted italic border-2 border-dashed border-theme-border rounded-2xl">
                        Još nema aktivnosti za odabrani filter. Čim neki operater unese prvi trupac, paket, ponudu ili račun, pojavit će se ovdje uživo!
                    </div>
                ) : (
                    <div className="space-y-2 max-h-[600px] overflow-y-auto custom-scrollbar pr-1">
                        {filtriraniDogadjaji.slice(0, 120).map((d) => {
                            const isNew = newKeys.has(d.key);
                            return (
                                <div
                                    key={d.key}
                                    onClick={() => d.akcijaKlik && d.akcijaKlik()}
                                    className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                        d.akcijaKlik ? 'cursor-pointer hover:border-theme-accent' : ''
                                    } ${
                                        isNew
                                            ? 'bg-emerald-950/35 border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.25)]'
                                            : d.jeNacrt
                                                ? 'bg-amber-950/15 border-amber-500/40'
                                                : d.jeAlarm
                                                    ? 'bg-red-950/15 border-red-500/40'
                                                    : 'bg-theme-panel border-theme-border'
                                    }`}
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${BADGE_STYLE[d.modul] || BADGE_STYLE.nadzor}`}>
                                                {d.ikona} {d.modulNaziv}
                                            </span>
                                            {isNew && (
                                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500 text-black animate-pulse">
                                                    ● NOVO
                                                </span>
                                            )}
                                            <span className="text-[10px] font-mono text-theme-muted">{fmtVrijeme(d.ts)}</span>
                                        </div>
                                        <p className="text-xs font-black text-theme-text">{d.naslov}</p>
                                        <p className="text-[11px] text-theme-muted font-medium mt-0.5 break-words">{d.opis}</p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-[10px] font-black px-2.5 py-1 rounded-xl bg-theme-card border border-theme-border text-theme-text">
                                            👤 {d.korisnik}
                                        </span>
                                        {d.akcijaKlik && (
                                            <span className="text-[10px] font-black text-theme-accent uppercase hidden sm:inline">→</span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

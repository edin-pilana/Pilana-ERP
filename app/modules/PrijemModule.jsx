"use client";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../utils/supabaseClient';
import MasterHeader from '../components/MasterHeader';
import PametniDialog from '../components/PametniDialog';
import ScannerOverlay from '../components/ScannerOverlay';
import DatumInput from '../components/DatumInput';
import { formatBrojBHS } from '../utils/dateHelpers';
import { daLiJeOffline, daLiJeMreznaGreska, dodajUOfflineRed } from '../utils/offlineQueue';
import { useSaaS } from '../utils/useSaaS';
import { toast } from 'sonner';

const shiftDateString = (isoStr, days) => {
    if (!isoStr) return new Date().toISOString().split('T')[0];
    const d = new Date(isoStr); d.setDate(d.getDate() + days); return d.toISOString().split('T')[0];
};

// Pomoćna funkcija koja pretvara stare span vrijednosti (col-span-1, col-span-2) u 12-kolonski sistem (1/4, 1/3, 1/2, FULL)
const normalizujSpan12 = (span) => {
    if (!span) return 'col-span-6';
    if (span === 'col-span-12' || span === 'col-span-4' && false) return 'col-span-12';
    if (span === 'col-span-12') return 'col-span-12'; // 100% (FULL)
    if (span === 'col-span-6') return 'col-span-6';   // 50% (1/2)
    if (span === 'col-span-4') return 'col-span-4';   // 33.3% (1/3)
    if (span === 'col-span-3') return 'col-span-3';   // 25% (1/4)
    // Mapiranje starih vrijednosti iz baze ako su ostale iz 2-kolonskog ili 4-kolonskog grida:
    if (span === 'col-span-1') return 'col-span-6';
    if (span === 'col-span-2') return 'col-span-6';
    return 'col-span-6';
};

export default function PrijemModule({ user, header, setHeader, onExit }) {

    // 🟢 SUPER GOD MODE - DEFAULTS (12-kolonski sistem: 12 = FULL, 6 = 1/2, 4 = 1/3, 3 = 1/4)
    const saas = useSaaS('prijem_trupaca', {
        boja_kartice: '',
        boja_slova: '',
        velicina_naslova: '16',
        naslov_zaglavlja: 'ZAGLAVLJE OTPREMNICE',
        naslov_skenera: 'SKENIRAJ QR KOD TRUPCA',

        font_family: 'Inter, sans-serif',
        label_color: '',
        label_size: '9',
        label_weight: '900',
        input_color: '',
        input_bg: '',
        input_size: '12',
        input_weight: '900',
        input_border_color: '',
        input_radius: '12',

        polja_zaglavlje: [
            { id: 'sumarija', label: 'ŠUMARIJA', span: 'col-span-6' },
            { id: 'podruznica', label: 'PODRUŽNICA', span: 'col-span-6' },
            { id: 'prevoznik', label: 'PREVOZNIK', span: 'col-span-6' },
            { id: 'odjel', label: 'ODJEL', span: 'col-span-6' },
            { id: 'otpremnica_datum', label: 'DATUM OTPR.', span: 'col-span-6' },
            { id: 'otpremnica_broj', label: 'BROJ OTPREMNICE', span: 'col-span-6' }
        ],
        polja_unos: [
            { id: 'plocica', label: 'BROJ PLOČICE', span: 'col-span-6' },
            { id: 'redni', label: 'REDNI BROJ (OPCIONO)', span: 'col-span-6' },
            { id: 'vrsta', label: 'VRSTA DRVETA', span: 'col-span-6' },
            { id: 'klasa', label: 'KLASA', span: 'col-span-6' },
            { id: 'duzina', label: 'DUŽINA (M)', span: 'col-span-6' },
            { id: 'promjer', label: 'PREČNIK (CM)', span: 'col-span-6' }
        ]
    });

    // Stilovi za naprednu tipografiju
    const labelStyle = {
        color: saas.ui.label_color || 'var(--text-muted)',
        fontSize: saas.ui.label_size ? `${saas.ui.label_size}px` : '9px',
        fontWeight: saas.ui.label_weight || '900',
        fontFamily: saas.ui.font_family || 'inherit',
    };

    const inputStyle = {
        color: saas.ui.input_color || 'var(--text-primary)',
        backgroundColor: saas.ui.input_bg || 'var(--bg-panel)',
        borderColor: saas.ui.input_border_color || 'var(--border-color)',
        fontSize: saas.ui.input_size ? `${saas.ui.input_size}px` : '12px',
        fontWeight: saas.ui.input_weight || '900',
        fontFamily: saas.ui.font_family || 'inherit',
        borderRadius: saas.ui.input_radius ? `${saas.ui.input_radius}px` : '12px',
    };

    const scannerStyle = {
        color: saas.ui.input_color || 'var(--text-primary)',
        fontFamily: saas.ui.font_family || 'inherit',
    };

    const resetToThemeDefaults = () => {
        saas.setUi({
            ...saas.ui,
            boja_kartice: '', boja_slova: '', label_color: '', input_color: '', input_bg: '', input_border_color: ''
        });
    };

    const aktivnaPoljaZaglavlja = saas.ui.polja_zaglavlje?.length > 0 ? saas.ui.polja_zaglavlje : saas.defaultConfig.polja_zaglavlje;
    const aktivnaPoljaUnosa = saas.ui.polja_unos?.length > 0 ? saas.ui.polja_unos : saas.defaultConfig.polja_unos;

    // 🟢 DRAG & DROP I PROMJENA VELIČINE POLJA (1/4, 1/3, 1/2, FULL) ZA SVE SEKCIJE
    const dragItem = useRef(null);
    const dragOverItem = useRef(null);

    const handleDragStart = (e, index, listaIme) => {
        dragItem.current = { index, listaIme };
    };
    const handleDragEnter = (e, index) => {
        dragOverItem.current = index;
    };
    const handleDrop = (listaIme) => {
        if (!dragItem.current || dragOverItem.current === null || dragItem.current.listaIme !== listaIme) return;
        const izvornaLista = listaIme === 'polja_zaglavlje' ? aktivnaPoljaZaglavlja : aktivnaPoljaUnosa;
        const novaLista = [...izvornaLista];
        const premjesteni = novaLista[dragItem.current.index];
        novaLista.splice(dragItem.current.index, 1);
        novaLista.splice(dragOverItem.current, 0, premjesteni);
        dragItem.current = null;
        dragOverItem.current = null;
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };

    const promijeniSirinuPolja = (listaIme, index, noviSpan) => {
        const izvornaLista = listaIme === 'polja_zaglavlje' ? aktivnaPoljaZaglavlja : aktivnaPoljaUnosa;
        const novaLista = [...izvornaLista];
        novaLista[index] = { ...novaLista[index], span: noviSpan };
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };

    const promijeniNazivPolja = (listaIme, index, noviLabel) => {
        const izvornaLista = listaIme === 'polja_zaglavlje' ? aktivnaPoljaZaglavlja : aktivnaPoljaUnosa;
        const novaLista = [...izvornaLista];
        novaLista[index] = { ...novaLista[index], label: noviLabel };
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };

    const [tab, setTab] = useState('prijem');
    const [sumarijeList, setSumarijeList] = useState([]);
    const [podruzniceList, setPodruzniceList] = useState([]);
    const [prevozniciList, setPrevozniciList] = useState([]);
    const [odjeliList, setOdjeliList] = useState([]);
    const [vrsteList, setVrsteList] = useState([]);
    const [klaseList, setKlaseList] = useState([]);
    const [podruzniceBaza, setPodruzniceBaza] = useState([]);
    const [cjenovnikBaza, setCjenovnikBaza] = useState([]);

    const [dialog, setDialog] = useState({ isOpen: false });
    const prikaziDialog = (opcije) => setDialog({ isOpen: true, confirmText: 'POTVRDI', cancelText: 'ZATVORI', ...opcije });
    const zatvoriDialog = () => setDialog({ isOpen: false });

    const [pHeader, setPHeader] = useState({
        sumarija: typeof window !== 'undefined' ? localStorage.getItem('pr_sumarija') || '' : '',
        podruznica: typeof window !== 'undefined' ? localStorage.getItem('pr_podruznica') || '' : '',
        prevoznik: typeof window !== 'undefined' ? localStorage.getItem('pr_prevoznik') || '' : '',
        odjel: typeof window !== 'undefined' ? localStorage.getItem('pr_odjel') || '' : '',
        otpremnica_broj: typeof window !== 'undefined' ? (localStorage.getItem('pr_otpremnica_broj') || localStorage.getItem('pr_otpr_broj') || '') : '',
        otpremnica_datum: typeof window !== 'undefined' ? (localStorage.getItem('pr_otpremnica_datum') || localStorage.getItem('pr_otpr_datum') || new Date().toISOString().split('T')[0]) : new Date().toISOString().split('T')[0]
    });

    const [scan, setScan] = useState(() => {
        if (typeof window !== 'undefined') return localStorage.getItem('pr_scan') || '';
        return '';
    });

    const [form, setForm] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('pr_form');
            if (saved) {
                try { return JSON.parse(saved); } catch (e) { }
            }
        }
        return { broj_plocice: '', redni_broj: '', vrsta: '', klasa: '', duzina: '', promjer: '', isKontrola: false, kontrolna_duzina: '', kontrolni_promjer: '' };
    });

    useEffect(() => { if (typeof window !== 'undefined') localStorage.setItem('pr_scan', scan); }, [scan]);
    useEffect(() => { if (typeof window !== 'undefined') localStorage.setItem('pr_form', JSON.stringify(form)); }, [form]);

    const [isScanning, setIsScanning] = useState(false);
    const [scanTarget, setScanTarget] = useState('unos');
    const [listaPrijema, setListaPrijema] = useState([]);
    const [fokusUnosOpen, setFokusUnosOpen] = useState(false);
    const [zadnjiDodaniTrupac, setZadnjiDodaniTrupac] = useState(null);
    const scanTimerRef = useRef(null);
    const prijemLoadSeqRef = useRef(0);

    const [krojenjeScan, setKrojenjeScan] = useState('');
    const [majkaTrupac, setMajkaTrupac] = useState(null);
    const [brojDjece, setBrojDjece] = useState(2);
    const [djecaTrupci, setDjecaTrupci] = useState([]);
    const [dodajKaloKaoTrupac, setDodajKaloKaoTrupac] = useState(false);
    const [kaloPlocica, setKaloPlocica] = useState('');

    const refs = {
        sumarija: useRef(null), podruznica: useRef(null), prevoznik: useRef(null), odjel: useRef(null),
        otpremnica_datum: useRef(null), otpremnica_broj: useRef(null), scan: useRef(null), plocica: useRef(null),
        redni: useRef(null), duzina: useRef(null), promjer: useRef(null), btn_dodaj: useRef(null)
    };

    const zapisiU_Log = async (akcija, detalji) => {
        await supabase.from('sistem_audit_log').insert([{
            korisnik: user?.ime_prezime || 'Nepoznat',
            akcija,
            detalji,
            nivo_alarma: 'INFO',
            pregledano: true,
        }]);
    };

    const handleEnter = (e, nextRef) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            nextRef?.current?.focus();
        }
    };

    useEffect(() => {
        if (majkaTrupac) {
            const arr = Array.from({ length: brojDjece }).map((_, i) => djecaTrupci[i] || { id: '', duzina: '', promjer: '' });
            setDjecaTrupci(arr);
        }
    }, [brojDjece, majkaTrupac]);

    const calcVol = (l, d) => {
        const len = parseFloat(l);
        const dia = parseFloat(d);
        if (isNaN(len) || isNaN(dia) || len <= 0 || dia <= 0 || len > 50 || dia > 300) return 0;
        const r = dia / 200;
        const vol = r * r * Math.PI * len;
        return isFinite(vol) ? vol : 0;
    };

    const trenutnaDjecaVolume = useMemo(() => { return djecaTrupci.reduce((sum, dj) => sum + calcVol(dj.duzina, dj.promjer), 0); }, [djecaTrupci]);
    const kaloVolume = useMemo(() => {
        if (!majkaTrupac) return 0;
        const izvornaVol = parseFloat(majkaTrupac.kontrolna_zapremina || majkaTrupac.zapremina || 0);
        const vol = izvornaVol - trenutnaDjecaVolume;
        return vol > 0 ? vol : 0;
    }, [majkaTrupac, trenutnaDjecaVolume]);

    useEffect(() => {
        const channel = supabase.channel(`prijem_live_sync_${Math.random()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'trupci' }, () => { loadPrijemList(); }).subscribe();
        return () => { supabase.removeChannel(channel); };
    }, [pHeader.otpremnica_broj]);

    useEffect(() => {
        const fetchMostUsed = async () => {
            const { data } = await supabase.from('trupci').select('sumarija, podruznica, prevoznik').order('created_at', { ascending: false }).limit(100);
            if (data && data.length > 0) {
                const sCounts = {}; const pCounts = {}; const prvCounts = {};
                data.forEach(d => {
                    if (d.sumarija) sCounts[d.sumarija] = (sCounts[d.sumarija] || 0) + 1;
                    if (d.podruznica) pCounts[d.podruznica] = (pCounts[d.podruznica] || 0) + 1;
                    if (d.prevoznik) prvCounts[d.prevoznik] = (prvCounts[d.prevoznik] || 0) + 1;
                });

                const topSumarija = Object.keys(sCounts).sort((a, b) => sCounts[b] - sCounts[a])[0];
                const topPodruznica = Object.keys(pCounts).sort((a, b) => pCounts[b] - pCounts[a])[0];
                const topPrevoznik = Object.keys(prvCounts).sort((a, b) => prvCounts[b] - prvCounts[a])[0];

                setPHeader(prev => {
                    let hasChanges = false;
                    const newHeader = { ...prev };
                    if (!prev.sumarija && topSumarija) { newHeader.sumarija = topSumarija; hasChanges = true; }
                    if (!prev.podruznica && topPodruznica) { newHeader.podruznica = topPodruznica; hasChanges = true; }
                    if (!prev.prevoznik && topPrevoznik) { newHeader.prevoznik = topPrevoznik; hasChanges = true; }
                    return hasChanges ? newHeader : prev;
                });
            }
        };

        supabase.from('sumarije').select('naziv').then(({ data }) => { if (data) setSumarijeList(data.map(d => ({ naziv: d.naziv }))); });
        supabase.from('prevoznici').select('naziv').then(({ data }) => { if (data) setPrevozniciList(data.map(d => ({ naziv: d.naziv }))); });
        supabase.from('trupci').select('odjel').neq('odjel', null).then(({ data }) => { if (data) setOdjeliList([...new Set(data.map(d => d.odjel).filter(Boolean))].map(o => ({ naziv: o }))); });
        supabase.from('vrste_drveta').select('naziv').then(({ data }) => { if (data && data.length > 0) { setVrsteList(data.map(d => d.naziv)); if (!form.vrsta) setForm(f => ({ ...f, vrsta: data[0].naziv })); } });
        supabase.from('klase_trupaca').select('naziv').then(({ data }) => { if (data && data.length > 0) { setKlaseList(data.map(d => d.naziv)); if (!form.klasa) setForm(f => ({ ...f, klasa: data[0].naziv })); } });
        supabase.from('cjenovnik_trupaca').select(`cijena_po_m3, sumarije(naziv), vrste_drveta(naziv), klase_trupaca(naziv)`).then(({ data }) => setCjenovnikBaza(data || []));

        fetchMostUsed();
    }, []);

    useEffect(() => {
        const cleanBroj = (pHeader.otpremnica_broj || '').trim();
        if (!cleanBroj) {
            prijemLoadSeqRef.current += 1;
            setListaPrijema([]);
            return;
        }
        const timer = setTimeout(() => { loadPrijemList(cleanBroj); }, 150);
        return () => clearTimeout(timer);
    }, [pHeader.otpremnica_broj]);

    useEffect(() => {
        if (pHeader.sumarija) {
            supabase.from('podruznice').select('*').eq('sumarija_naziv', pHeader.sumarija).then(({ data }) => {
                const list = data || []; setPodruzniceBaza(list); setPodruzniceList(list.map(d => ({ naziv: d.naziv })));
            });
        }
    }, [pHeader.sumarija]);

    const loadPrijemList = async (overrideBroj = null) => {
        const cleanBroj = String(overrideBroj !== null ? overrideBroj : (pHeader.otpremnica_broj || '')).trim().toUpperCase();
        const mySeq = ++prijemLoadSeqRef.current;
        if (!cleanBroj) {
            setListaPrijema([]);
            return;
        }
        const { data, error } = await supabase
            .from('trupci')
            .select('*')
            .ilike('otpremnica_broj', cleanBroj)
            .eq('zakljucen_prijem', false)
            .order('created_at', { ascending: false });
        if (mySeq !== prijemLoadSeqRef.current) return;
        if (!error) setListaPrijema(data || []);
    };

    const updateHeader = (key, val) => {
        const updated = { ...pHeader, [key]: val };
        setPHeader(updated);
        localStorage.setItem(`pr_${key}`, val);
    };

    const provjeriOtpremnicu = async (broj) => {
        const cleanBroj = String(broj || '').trim().toUpperCase();
        if (!cleanBroj) return;
        loadPrijemList(cleanBroj);
        if (!pHeader.sumarija) return;
        let query = supabase.from('trupci').select('zakljucen_prijem').ilike('otpremnica_broj', cleanBroj).eq('sumarija', pHeader.sumarija);
        if (pHeader.podruznica) query = query.eq('podruznica', pHeader.podruznica);
        else query = query.is('podruznica', null);
        const { data } = await query.limit(1);

        if (data && data.length > 0 && data[0].zakljucen_prijem) {
            prikaziDialog({
                tip: 'upozorenje', naslov: 'Otpremnica Zaključena!',
                poruka: `Otpremnica broj ${broj} iz odabrane šumarije je VEĆ UNESENA I ZAKLJUČENA!\n\nDa li želite da je OTKLJUČATE kako biste naknadno vršili izmjene (Edit mod)?\nOva akcija će biti prijavljena Superadminu.`,
                confirmText: '🔓 OTKLJUČAJ (EDIT MOD)', cancelText: '✕ ODUSTANI',
                onConfirm: async () => {
                    let updateQuery = supabase.from('trupci').update({ zakljucen_prijem: false }).eq('otpremnica_broj', broj).eq('sumarija', pHeader.sumarija);
                    if (pHeader.podruznica) updateQuery = updateQuery.eq('podruznica', pHeader.podruznica);
                    else updateQuery = updateQuery.is('podruznica', null);
                    await updateQuery;
                    await zapisiU_Log('OTKLJUČAN_ZAVRŠEN_PRIJEM', `Otključana otpremnica ${broj} (${pHeader.sumarija}) radi naknadnih izmjena.`, null, { otpremnica: broj, sumarija: pHeader.sumarija });
                    loadPrijemList(); zatvoriDialog();
                },
                onCancel: () => { updateHeader('otpremnica_broj', ''); setFokusUnosOpen(false); zatvoriDialog(); }
            });
        }
    };

    const otvoriFokusUnosTrupaca = (saKamerom = false) => {
        if (!pHeader.sumarija || !String(pHeader.otpremnica_broj || '').trim()) {
            prikaziDialog({
                tip: 'upozorenje',
                naslov: 'Popunite Zaglavlje Otpremnice',
                poruka: 'Prije skeniranja i unosa trupaca odaberite Šumariju i upišite Broj Otpremnice u zaglavlju.',
                onCancel: () => {
                    zatvoriDialog();
                    setTimeout(() => {
                        if (!pHeader.sumarija) refs.sumarija.current?.focus();
                        else refs.otpremnica_broj.current?.focus();
                    }, 80);
                }
            });
            return;
        }
        provjeriOtpremnicu(String(pHeader.otpremnica_broj).trim().toUpperCase());
        setFokusUnosOpen(true);
        if (saKamerom) {
            setScanTarget('unos');
            setIsScanning(true);
        } else {
            setTimeout(() => refs.scan.current?.focus(), 120);
        }
    };

    useEffect(() => {
        if (!fokusUnosOpen) return;
        const onKey = (e) => {
            if (e.key === 'Escape' && !dialog.isOpen && !isScanning) {
                setFokusUnosOpen(false);
            }
        };
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener('keydown', onKey);
        };
    }, [fokusUnosOpen, dialog.isOpen, isScanning]);

    const calculatedZapremina = useMemo(() => {
        if (!form.duzina || !form.promjer) return "0.00";
        return calcVol(form.duzina, form.promjer).toFixed(2);
    }, [form.duzina, form.promjer]);

    const calculatedKontrolnaZapremina = useMemo(() => {
        if (!form.kontrolna_duzina || !form.kontrolni_promjer) return "0.00";
        return calcVol(form.kontrolna_duzina, form.kontrolni_promjer).toFixed(2);
    }, [form.kontrolna_duzina, form.kontrolni_promjer]);

    const processScanValue = async (val) => {
        const id = val.toUpperCase().trim();
        const { data: existing } = await supabase.from('trupci').select('*').eq('id', id).maybeSingle();

        if (existing) {
            const isEditingMode = listaPrijema.some(t => t.id === id);
            if (isEditingMode) {
                const trupacIzListe = listaPrijema.find(t => t.id === id);
                prikaziDialog({
                    tip: 'info', naslov: 'Trupac već skeniran',
                    poruka: `Trupac sa QR kodom ${id} je već dodan na ovu otpremnicu.\n\nŽelite li uređivati njegove podatke?`,
                    confirmText: '✏️ DA, UREDI', cancelText: '✕ ODUSTANI',
                    onConfirm: () => { pokreniIzmjenuTrupca(trupacIzListe); zatvoriDialog(); },
                    onCancel: () => { setScan(''); zatvoriDialog(); setTimeout(() => refs.scan.current?.focus(), 100); }
                });
            } else {
                prikaziDialog({
                    tip: 'greska', naslov: 'Iskorišten Kod',
                    poruka: `QR KOD JE VEĆ ISKORIŠTEN!\nTrenutni status: ${existing.status}\nOtpremnica: ${existing.otpremnica_broj}\nSkenirajte drugu pločicu.`,
                    onCancel: () => { setScan(''); zatvoriDialog(); setTimeout(() => refs.scan.current?.focus(), 100); }
                });
            }
        } else {
            refs.plocica.current?.focus();
        }
    };

    const handleScanInput = (val, isEnter = false) => {
        setScan(val);
        if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
        if (!val) return;
        if (isEnter) { processScanValue(val); } else if (val.length >= 3) { scanTimerRef.current = setTimeout(() => processScanValue(val), 1000); }
    };

    const handleKrojenjeScanInput = (val, isEnter = false) => {
        setKrojenjeScan(val);
        if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
        if (!val) return;
        if (isEnter) ucitajMajkuTrupac(val); else scanTimerRef.current = setTimeout(() => ucitajMajkuTrupac(val), 1500);
    };

    const ucitajMajkuTrupac = async (val) => {
        const id = val.toUpperCase().trim();
        const { data } = await supabase.from('trupci').select('*').eq('id', id).maybeSingle();
        if (data) {
            const st = String(data.status || '').toLowerCase().trim();
            if (st === 'prekrojeno') return prikaziDialog({ tip: 'upozorenje', naslov: 'Već Prekrojen', poruka: `Trupac ${id} je već ranije prekrojen!`, onCancel: zatvoriDialog });
            if (st === 'prorezano') return prikaziDialog({ tip: 'greska', naslov: 'Već na brenti', poruka: `Trupac ${id} je već izrezan na brenti i ne može se krojiti!`, onCancel: zatvoriDialog });
            if (st && st !== 'na_lageru') return prikaziDialog({ tip: 'greska', naslov: 'Nedostupan trupac', poruka: `Trupac ${id} nije na lageru (status: ${data.status}).`, onCancel: zatvoriDialog });
            setMajkaTrupac(data); setKrojenjeScan('');
        } else {
            prikaziDialog({ tip: 'greska', naslov: 'Nepoznat trupac', poruka: `Trupac ${id} ne postoji u bazi.`, onCancel: zatvoriDialog }); setKrojenjeScan('');
        }
    };

    const pokreniIzmjenuTrupca = (t) => {
        setScan(t.id);
        setForm(prev => ({
            ...prev,
            broj_plocice: t.broj_plocice || '', redni_broj: t.redni_broj || '',
            vrsta: t.vrsta || vrsteList[0] || '', klasa: t.klasa || klaseList[0] || '',
            duzina: t.duzina || '', promjer: t.promjer || '',
            isKontrola: !!t.kontrolna_zapremina,
            kontrolna_duzina: t.kontrolna_duzina || '', kontrolni_promjer: t.kontrolni_promjer || ''
        }));
        if (!saas.isEditMode) {
            setFokusUnosOpen(true);
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        setTimeout(() => refs.plocica.current?.focus(), 120);
    };

    const isEditingTrupac = listaPrijema.some(t => t.id === scan.toUpperCase().trim());

    const snimiTrupac = async () => {
        if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
        if (!pHeader.otpremnica_broj || !pHeader.sumarija) return prikaziDialog({ tip: 'upozorenje', naslov: 'Fale podaci', poruka: "Popunite Šumariju i Broj Otpremnice u Zaglavlju!", onCancel: zatvoriDialog });
        if (!scan || !scan.trim()) return prikaziDialog({ tip: 'upozorenje', naslov: 'Fali QR Kod', poruka: "Skenirajte ili unesite QR kod trupca!", onCancel: zatvoriDialog });

        const duzVal = parseFloat(form.duzina);
        const promVal = parseFloat(form.promjer);
        if (isNaN(duzVal) || duzVal <= 0 || isNaN(promVal) || promVal <= 0) {
            return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravne Dimenzije', poruka: "Dužina (m) i Prečnik (cm) trupca moraju biti pozitivni brojevi veći od nule (0)!", onCancel: zatvoriDialog });
        }
        if (duzVal > 50 || promVal > 300 || !isFinite(duzVal) || !isFinite(promVal)) {
            return prikaziDialog({ tip: 'greska', naslov: 'Nerealne Dimenzije', poruka: "Unesene dimenzije prelaze maksimalne dozvoljene granice (max dužina 50 m, max prečnik 300 cm)!", onCancel: zatvoriDialog });
        }

        if (form.isKontrola) {
            const kDuz = parseFloat(form.kontrolna_duzina);
            const kProm = parseFloat(form.kontrolni_promjer);
            if (isNaN(kDuz) || kDuz <= 0 || isNaN(kProm) || kProm <= 0 || kDuz > 50 || kProm > 300) {
                return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravne Kontrolne Mjere', poruka: "Uključili ste kontrolno mjerenje. Stvarna dužina (m) i stvarni prečnik (cm) moraju biti veći od 0 (i u realnim granicama do 50m / 300cm)!", onCancel: zatvoriDialog });
            }
        }

        const trupacID = scan.toUpperCase().trim();
        const zapreminaPapir = parseFloat(calculatedZapremina);
        const zapreminaKontrola = form.isKontrola ? parseFloat(calculatedKontrolnaZapremina) : null;
        if (zapreminaPapir <= 0 || !isFinite(zapreminaPapir) || (form.isKontrola && (zapreminaKontrola <= 0 || !isFinite(zapreminaKontrola)))) {
            return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravna Zapremina', poruka: "Izračunata zapremina trupca mora biti veća od 0.00 m³!", onCancel: zatvoriDialog });
        }

        const zapreminaZaObracun = form.isKontrola ? zapreminaKontrola : zapreminaPapir;
        const podrObj = podruzniceBaza.find(p => p.naziv === pHeader.podruznica && p.sumarija_naziv === pHeader.sumarija);
        const prevozPoKubiku = podrObj ? parseFloat(podrObj.cijena_prevoza_po_m3 || 0) : 0;
        const cjenObj = cjenovnikBaza.find(c => c.sumarije?.naziv === pHeader.sumarija && c.vrste_drveta?.naziv === form.vrsta && c.klase_trupaca?.naziv === form.klasa);
        const cijenaTrupcaPoKubiku = cjenObj ? parseFloat(cjenObj.cijena_po_m3 || 0) : 0;
        const konacna_nabavna_vrijednost = (cijenaTrupcaPoKubiku + prevozPoKubiku) * zapreminaZaObracun;

        const trupacData = {
            id: trupacID, broj_plocice: form.broj_plocice || null, redni_broj: form.redni_broj || null,
            vrsta: form.vrsta, klasa: form.klasa, duzina: duzVal, promjer: promVal,
            zapremina: zapreminaPapir, kontrolna_duzina: form.isKontrola ? parseFloat(form.kontrolna_duzina) : null,
            kontrolni_promjer: form.isKontrola ? parseFloat(form.kontrolni_promjer) : null, kontrolna_zapremina: zapreminaKontrola,
            sumarija: pHeader.sumarija, podruznica: pHeader.podruznica || null, otpremnica_broj: pHeader.otpremnica_broj.trim(),
            otpremnica_datum: pHeader.otpremnica_datum, prevoznik: pHeader.prevoznik || null, odjel: pHeader.odjel || null,
            snimio_korisnik: user?.ime_prezime || 'Nepoznat', datum_prijema: new Date().toISOString().split('T')[0],
            zakljucen_prijem: false, status: 'na_lageru', nabavna_vrijednost: konacna_nabavna_vrijednost
        };

        const isUpdate = listaPrijema.some(t => t.id === trupacID);
        const stariPodaci = isUpdate ? listaPrijema.find(t => t.id === trupacID) : null;

        // Zaštita da brzi klik Snimi ne pregazi već prorezan/prekrojeno ili trupac sa druge otpremnice (preskače mrežni upit ako smo trenutno offline)
        if (!isUpdate && !daLiJeOffline()) {
            try {
                const { data: vecPostoji } = await supabase.from('trupci').select('id, status, otpremnica_broj, zakljucen_prijem').eq('id', trupacID).maybeSingle();
                if (vecPostoji) {
                    return prikaziDialog({
                        tip: 'greska',
                        naslov: 'Dupli QR Kod Trupca',
                        poruka: `Trupac ${trupacID} već postoji u bazi (Otpremnica: ${vecPostoji.otpremnica_broj || '-'}, Status: ${vecPostoji.status || '-'}) i ne može biti prebrisan!`,
                        onCancel: zatvoriDialog
                    });
                }
            } catch (e) {
                // Ako je pukla mreža tokom provjere, nastavljamo u offline red ispod
            }
        }

        const spasiOfflineTrupac = () => {
            dodajUOfflineRed({
                tip: 'PRIJEM_TRUPAC_UPSERT',
                opis: `Trupac ${trupacID} (${zapreminaZaObracun.toFixed(2)} m³ • ${pHeader.sumarija})`,
                data: { trupacData },
            });
            setListaPrijema(prev => {
                const bez = prev.filter(t => t.id !== trupacID);
                return [trupacData, ...bez];
            });
            if (typeof window !== 'undefined' && window.navigator.vibrate) window.navigator.vibrate(100);
            setZadnjiDodaniTrupac({
                id: trupacID,
                plocica: form.broj_plocice || '-',
                m3: zapreminaZaObracun.toFixed(2),
                isUpdate,
                vrijeme: `${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (Offline)`
            });
            setScan('');
            setForm(prev => ({ ...prev, broj_plocice: '', redni_broj: '', duzina: '', promjer: '', isKontrola: false, kontrolna_duzina: '', kontrolni_promjer: '' }));
            setTimeout(() => refs.scan.current?.focus(), 80);
        };

        if (daLiJeOffline()) {
            spasiOfflineTrupac();
            return;
        }

        let upsertErr = null;
        try {
            const { error } = await supabase.from('trupci').upsert([trupacData]);
            upsertErr = error;
        } catch (netErr) {
            upsertErr = netErr;
        }
        if (upsertErr) {
            if (daLiJeMreznaGreska(upsertErr)) {
                spasiOfflineTrupac();
                return;
            }
            return prikaziDialog({ tip: 'greska', naslov: 'Baza Greška', poruka: upsertErr.message || String(upsertErr), onCancel: zatvoriDialog });
        }

        if (isUpdate) { await zapisiU_Log('IZMJENA_TRUPCA_NA_PRIJEMU', `Izmijenjen trupac ${trupacID} na otpremnici ${pHeader.otpremnica_broj}.`, stariPodaci, trupacData); }

        if (typeof window !== 'undefined' && window.navigator.vibrate) window.navigator.vibrate(100);
        setZadnjiDodaniTrupac({
            id: trupacID,
            plocica: form.broj_plocice || '-',
            m3: zapreminaZaObracun.toFixed(2),
            isUpdate,
            vrijeme: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        });
        setScan('');
        setForm(prev => ({ ...prev, broj_plocice: '', redni_broj: '', duzina: '', promjer: '', isKontrola: false, kontrolna_duzina: '', kontrolni_promjer: '' }));
        await loadPrijemList();
        setTimeout(() => refs.scan.current?.focus(), 80);
    };

    const obrisiTrupacSaPrijema = (t, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Trupca sa Otpremnice',
            poruka: `Da li ste sigurni da želite obrisati trupac ${t.id} (Pločica: ${t.broj_plocice || '-'}, ${t.zapremina} m³) sa ove otpremnice?`,
            confirmText: '🗑️ OBRIŠI TRUPAC',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                await zapisiU_Log('BRISANJE_TRUPCA_SA_PRIJEMA', `Obrisan trupac ${t.id} sa otpremnice ${pHeader.otpremnica_broj}.`, t, null);
                await supabase.from('trupci').delete().eq('id', t.id);
                loadPrijemList();
                zatvoriDialog();
                toast.info(`Trupac ${t.id} obrisan.`);
            },
            onCancel: zatvoriDialog
        });
    };

    const izvrsiKrojenje = async () => {
        if (!majkaTrupac) return;
        for (let i = 0; i < djecaTrupci.length; i++) {
            const dj = djecaTrupci[i];
            const dLen = parseFloat(dj.duzina);
            const dDia = parseFloat(dj.promjer);
            if (!dj.id || !dj.id.trim() || isNaN(dLen) || dLen <= 0 || dLen > 50 || isNaN(dDia) || dDia <= 0 || dDia > 300) {
                return prikaziDialog({ tip: 'upozorenje', naslov: 'Nepotpuni ili neispravni podaci', poruka: `Unesite validan QR KOD (ID), Dužinu (0–50 m) i Prečnik (0–300 cm) za trupac broj ${i + 1}!`, onCancel: zatvoriDialog });
            }
        }
        if (dodajKaloKaoTrupac && (!kaloPlocica || kaloPlocica.trim() === '')) { return prikaziDialog({ tip: 'upozorenje', naslov: 'Nepotpuni podaci', poruka: `Odabrali ste da zadužite kalo kao trupac. Skenirajte QR pločicu za kalo!`, onCancel: zatvoriDialog }); }

        // Zaštita da zbir dužina i zapremine novih komada ne prelazi originalni trupac (majku)
        const izvornaVol = parseFloat(majkaTrupac.kontrolna_zapremina || majkaTrupac.zapremina || 0);
        const izvornaDuzina = parseFloat(majkaTrupac.kontrolna_duzina || majkaTrupac.duzina || 0);
        const ukupnaDuzinaDjece = djecaTrupci.reduce((sum, dj) => sum + (parseFloat(dj.duzina) || 0), 0);
        if (izvornaVol > 0 && trenutnaDjecaVolume > izvornaVol + 0.002) {
            return prikaziDialog({
                tip: 'greska',
                naslov: 'Nemoguće Krojenje (Prekoračena Zapremina)',
                poruka: `Ukupna zapremina izrezanih komada (${trenutnaDjecaVolume.toFixed(3)} m³) prelazi zapreminu izvornog trupca (${izvornaVol.toFixed(3)} m³)!\nProvjerite dimenzije komada prije krojenja.`,
                onCancel: zatvoriDialog
            });
        }
        if (izvornaDuzina > 0 && ukupnaDuzinaDjece > izvornaDuzina + 0.05) {
            return prikaziDialog({
                tip: 'greska',
                naslov: 'Nemoguće Krojenje (Prekoračena Dužina)',
                poruka: `Ukupna dužina izrezanih komada (${ukupnaDuzinaDjece.toFixed(2)} m) prelazi dužinu izvornog trupca (${izvornaDuzina.toFixed(2)} m)!\nSmanjite dužine komada da odgovaraju originalnom trupcu.`,
                onCancel: zatvoriDialog
            });
        }

        const sviIdjevi = djecaTrupci.map(d => d.id.toUpperCase().trim());
        if (dodajKaloKaoTrupac) sviIdjevi.push(kaloPlocica.toUpperCase().trim());
        if (sviIdjevi.includes(String(majkaTrupac.id || '').toUpperCase().trim())) {
            return prikaziDialog({ tip: 'greska', naslov: 'Dupli Kodovi', poruka: `Novi komad ne može imati isti QR kod kao majka trupac (${majkaTrupac.id})!`, onCancel: zatvoriDialog });
        }
        if (new Set(sviIdjevi).size !== sviIdjevi.length) { return prikaziDialog({ tip: 'greska', naslov: 'Dupli Kodovi', poruka: "Imate iste QR kodove unutar ove forme za krojenje. Skenirajte različite pločice!", onCancel: zatvoriDialog }); }

        // Provjeri bazu PRIJE nego što dirneš majku trupac!
        const { data: postojeciUBazi } = await supabase.from('trupci').select('id').in('id', sviIdjevi);
        if (postojeciUBazi && postojeciUBazi.length > 0) {
            return prikaziDialog({
                tip: 'greska',
                naslov: 'QR Kod Već Postoji u Bazi',
                poruka: `Sljedeći QR kodovi već postoje u bazi: ${postojeciUBazi.map(x => x.id).join(', ')}.\nSkenirajte nekorištene pločice!`,
                onCancel: zatvoriDialog
            });
        }

        prikaziDialog({
            tip: 'info', naslov: 'Potvrdi Krojenje',
            poruka: `Da li ste sigurni da želite prekrojiti trupac ${majkaTrupac.id} na ${brojDjece} komada?\n(Kalo/otpad je ${kaloVolume.toFixed(2)} m³)\n\nOva akcija će arhivirati majku i zadužiti nove komade na lager.`,
            confirmText: '✅ PREKROJI I ZADUŽI', cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const ukupnaNovaKubikaza = trenutnaDjecaVolume + (dodajKaloKaoTrupac ? kaloVolume : 0);
                const majkaVrijednost = parseFloat(majkaTrupac.nabavna_vrijednost || 0);
                const noviTrupciPayload = [];
                const danasIso = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;

                djecaTrupci.forEach(dj => {
                    const vol = calcVol(dj.duzina, dj.promjer);
                    const cijena = ukupnaNovaKubikaza > 0 ? (vol / ukupnaNovaKubikaza) * majkaVrijednost : 0;
                    noviTrupciPayload.push({
                        id: dj.id.toUpperCase().trim(), parent_id: majkaTrupac.id, vrsta: majkaTrupac.vrsta, klasa: majkaTrupac.klasa,
                        duzina: parseFloat(dj.duzina), promjer: parseFloat(dj.promjer), zapremina: parseFloat(vol.toFixed(3)),
                        sumarija: majkaTrupac.sumarija, podruznica: majkaTrupac.podruznica, otpremnica_broj: majkaTrupac.otpremnica_broj,
                        otpremnica_datum: majkaTrupac.otpremnica_datum, prevoznik: majkaTrupac.prevoznik, odjel: majkaTrupac.odjel,
                        snimio_korisnik: user?.ime_prezime || 'Nepoznat', datum_prijema: danasIso,
                        zakljucen_prijem: true, status: 'na_lageru', nabavna_vrijednost: parseFloat(cijena.toFixed(2)),
                        broj_plocice: 'PREKROJENO', redni_broj: 'IZVEDENO'
                    });
                });

                if (dodajKaloKaoTrupac && kaloVolume > 0) {
                    const cijenaKalo = ukupnaNovaKubikaza > 0 ? (kaloVolume / ukupnaNovaKubikaza) * majkaVrijednost : 0;
                    noviTrupciPayload.push({
                        id: kaloPlocica.toUpperCase().trim(), parent_id: majkaTrupac.id, vrsta: majkaTrupac.vrsta, klasa: 'KALO/OGRJEV',
                        duzina: 0, promjer: 0, zapremina: parseFloat(kaloVolume.toFixed(3)),
                        sumarija: majkaTrupac.sumarija, podruznica: majkaTrupac.podruznica, otpremnica_broj: majkaTrupac.otpremnica_broj,
                        otpremnica_datum: majkaTrupac.otpremnica_datum, prevoznik: majkaTrupac.prevoznik, odjel: majkaTrupac.odjel,
                        snimio_korisnik: user?.ime_prezime || 'Nepoznat', datum_prijema: danasIso,
                        zakljucen_prijem: true, status: 'na_lageru', nabavna_vrijednost: parseFloat(cijenaKalo.toFixed(2)),
                        broj_plocice: 'KALO', redni_broj: 'OSTATAK'
                    });
                }

                const { error: err1 } = await supabase.from('trupci').update({ status: 'PREKROJENO' }).eq('id', majkaTrupac.id).eq('status', 'na_lageru');
                if (err1) return prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: err1.message, onCancel: zatvoriDialog });

                const { error: err2 } = await supabase.from('trupci').insert(noviTrupciPayload);
                if (err2) {
                    // Rollback majke na lager ako insert djece ne uspije!
                    await supabase.from('trupci').update({ status: 'na_lageru' }).eq('id', majkaTrupac.id);
                    return prikaziDialog({ tip: 'greska', naslov: 'Greška kod snimanja novih komada', poruka: `${err2.message}\n(Majka trupac ${majkaTrupac.id} je sigurno vraćena na lager.)`, onCancel: zatvoriDialog });
                }

                setMajkaTrupac(null); setBrojDjece(2); setDjecaTrupci([]); setDodajKaloKaoTrupac(false); setKaloPlocica('');
                zatvoriDialog();
                prikaziDialog({ tip: 'uspjeh', naslov: 'Uspješno Prekrojeno', poruka: `Trupac je uspješno razdužen i pretvoren u ${noviTrupciPayload.length} novih komada na lageru.`, onCancel: zatvoriDialog });
            },
            onCancel: zatvoriDialog
        });
    };

    const zakljuciOtpremnicu = async () => {
        if (listaPrijema.length === 0) return prikaziDialog({ tip: 'upozorenje', naslov: 'Prazno', poruka: "Nema trupaca na listi za zaključavanje.", onCancel: zatvoriDialog });
        prikaziDialog({
            tip: 'info',
            naslov: 'Zaključi Otpremnicu?',
            poruka: `Da li ste sigurni da želite ZAKLJUČITI OTPREMNICU ${pHeader.otpremnica_broj}?\nOvo će trajno potvrditi sve dodane trupce.`,
            confirmText: '✅ ZAKLJUČI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                for (let trupac of listaPrijema) await supabase.from('trupci').update({ zakljucen_prijem: true }).eq('id', trupac.id);
                ['pr_sumarija', 'pr_podruznica', 'pr_prevoznik', 'pr_odjel', 'pr_otpr_broj', 'pr_otpremnica_broj', 'pr_otpr_datum', 'pr_otpremnica_datum', 'pr_scan', 'pr_form'].forEach(k => localStorage.removeItem(k));
                setPHeader({ ...pHeader, sumarija: '', podruznica: '', prevoznik: '', odjel: '', otpremnica_broj: '' });
                setScan(''); setForm(prev => ({ ...prev, broj_plocice: '', redni_broj: '', duzina: '', promjer: '', isKontrola: false, kontrolna_duzina: '', kontrolni_promjer: '' }));
                setListaPrijema([]); setFokusUnosOpen(false); setZadnjiDodaniTrupac(null); zatvoriDialog();
                prikaziDialog({ tip: 'uspjeh', naslov: 'Zaključeno', poruka: "Otpremnica je uspješno zaključena i trupci su evidentirani.", onCancel: zatvoriDialog });
            },
            onCancel: zatvoriDialog
        });
    };

    const renderPolje = (polje, formData, setFormData) => {
        const actualId = polje.id === 'datum' ? 'otpremnica_datum' : (polje.id === 'broj' ? 'otpremnica_broj' : (polje.id === 'plocica' ? 'broj_plocice' : (polje.id === 'redni' ? 'redni_broj' : polje.id)));
        const val = formData[actualId] || '';
        const setVal = (v) => setFormData(actualId, v);

        const nextMap = { 'sumarija': refs.podruznica, 'podruznica': refs.prevoznik, 'prevoznik': refs.odjel, 'odjel': refs.otpremnica_datum, 'otpremnica_datum': refs.otpremnica_broj, 'otpremnica_broj': refs.scan, 'broj_plocice': refs.duzina, 'redni_broj': refs.duzina, 'duzina': refs.promjer, 'promjer': refs.btn_dodaj };

        if (['sumarija', 'podruznica', 'prevoznik'].includes(actualId)) {
            let listToUse = [];
            if (actualId === 'sumarija') listToUse = sumarijeList;
            if (actualId === 'podruznica') listToUse = podruzniceList;
            if (actualId === 'prevoznik') listToUse = prevozniciList;

            return (
                <div className="w-full h-full min-h-[45px] min-w-0">
                    <select ref={refs[actualId]} value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => handleEnter(e, nextMap[actualId])} className="w-full h-full min-h-[45px] min-w-0 px-3 bg-theme-panel border border-theme-border outline-none focus:border-theme-accent cursor-pointer uppercase shadow-inner transition-colors" style={inputStyle}>
                        <option value="">-- Odaberi --</option>
                        {listToUse.map(s => <option key={s.naziv} value={s.naziv}>{s.naziv}</option>)}
                    </select>
                </div>
            );
        }

        if (actualId === 'odjel') {
            return (
                <div className="w-full h-full min-h-[45px] min-w-0 relative">
                    <input list="odjeli-list" ref={refs[actualId]} value={val} onChange={e => setVal(e.target.value.toUpperCase())} onKeyDown={e => handleEnter(e, nextMap[actualId])} className="w-full h-full min-h-[45px] min-w-0 px-3 bg-theme-panel border border-theme-border outline-none focus:border-theme-accent uppercase shadow-inner transition-colors" style={inputStyle} placeholder="Unesi ili odaberi..." />
                    <datalist id="odjeli-list">{odjeliList.map(o => <option key={o.naziv} value={o.naziv} />)}</datalist>
                </div>
            );
        }

        if (actualId === 'otpremnica_datum') return (
            <DatumInput
                ref={refs.otpremnica_datum}
                value={val}
                onChange={e => setVal(e.target.value)}
                onKeyDown={e => handleEnter(e, nextMap[actualId])}
                className="w-full h-full min-h-[45px] min-w-0 shadow-inner"
                style={{ ...inputStyle, padding: '4px' }}
            />
        );

        if (actualId === 'otpremnica_broj') return (
            <input
                ref={refs.otpremnica_broj}
                type="text"
                value={val}
                onChange={e => setVal(e.target.value.toUpperCase())}
                onBlur={(e) => provjeriOtpremnicu(e.target.value.toUpperCase())}
                onKeyDown={e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!saas.isEditMode && pHeader.sumarija && String(val || '').trim()) {
                            otvoriFokusUnosTrupaca(false);
                        } else {
                            nextMap[actualId]?.current?.focus();
                        }
                    }
                }}
                className="w-full h-full min-h-[45px] min-w-0 p-3 bg-theme-panel border border-theme-border outline-none focus:border-theme-accent shadow-inner uppercase transition-colors"
                style={inputStyle}
                placeholder="Unesi broj..."
            />
        );
        if (actualId === 'broj_plocice') return <input ref={refs.plocica} type="text" value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => handleEnter(e, nextMap[actualId])} className="w-full h-11 min-w-0 px-2.5 py-2 bg-theme-panel border border-theme-border outline-none focus:border-theme-accent text-center shadow-inner transition-colors" style={inputStyle} placeholder="12345" />;
        if (actualId === 'redni_broj') return <input ref={refs.redni} type="text" value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => handleEnter(e, nextMap[actualId])} className="w-full h-11 min-w-0 px-2.5 py-2 bg-theme-panel border border-theme-border outline-none focus:border-theme-accent text-center shadow-inner transition-colors" style={inputStyle} placeholder="npr. 1" />;

        if (actualId === 'vrsta') return <select tabIndex="-1" ref={refs.vrsta} value={val} onChange={e => setVal(e.target.value)} className="w-full h-11 min-w-0 px-2.5 py-0 bg-theme-panel border border-theme-border outline-none uppercase text-center shadow-inner cursor-pointer transition-colors" style={inputStyle}>{vrsteList.map(v => <option key={v} value={v} className="bg-theme-panel text-theme-text">{v}</option>)}</select>;
        if (actualId === 'klasa') return <select tabIndex="-1" ref={refs.klasa} value={val} onChange={e => setVal(e.target.value)} className="w-full h-11 min-w-0 px-2.5 py-0 bg-theme-panel border border-theme-border outline-none uppercase text-center shadow-inner cursor-pointer transition-colors" style={inputStyle}>{klaseList.map(k => <option key={k} value={k} className="bg-theme-panel text-theme-text">{k}</option>)}</select>;

        if (actualId === 'duzina') {
            const bad = val !== '' && val !== null && val !== undefined && (isNaN(Number(val)) || Number(val) <= 0);
            return (
                <div className="w-full flex flex-col">
                    <input ref={refs.duzina} type="number" min="0.1" step="0.1" value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => handleEnter(e, nextMap[actualId])} className={`w-full h-12 min-w-0 px-2.5 py-2 bg-theme-panel border outline-none text-center shadow-inner transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${bad ? 'border-red-500 text-red-400 ring-2 ring-red-500/40' : 'border-theme-border focus:border-theme-accent'}`} style={{ ...inputStyle, fontSize: '16px' }} placeholder="0" />
                    {bad && <span data-testid="prijem-duzina-error" className="text-[9px] text-red-400 font-black text-center mt-0.5">⚠️ Dužina &gt; 0!</span>}
                </div>
            );
        }
        if (actualId === 'promjer') {
            const bad = val !== '' && val !== null && val !== undefined && (isNaN(Number(val)) || Number(val) <= 0);
            return (
                <div className="w-full flex flex-col">
                    <input ref={refs.promjer} type="number" min="1" step="1" value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => handleEnter(e, nextMap[actualId])} className={`w-full h-12 min-w-0 px-2.5 py-2 bg-theme-panel border outline-none text-center shadow-inner transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${bad ? 'border-red-500 text-red-400 ring-2 ring-red-500/40' : 'border-theme-border focus:border-theme-accent'}`} style={{ ...inputStyle, fontSize: '16px' }} placeholder="0" />
                    {bad && <span data-testid="prijem-promjer-error" className="text-[9px] text-red-400 font-black text-center mt-0.5">⚠️ Prečnik &gt; 0!</span>}
                </div>
            );
        }

        return null;
    };

    // Pomoćna komponenta za kontrolu širine polja (1/4, 1/3, 1/2, FULL) u God Mode-u
    const renderGodModeKontrolePolja = (listaIme, polje, index) => {
        const trenutniSpan = normalizujSpan12(polje.span);
        const opcije = [
            { label: '1/4', span: 'col-span-3' },
            { label: '1/3', span: 'col-span-4' },
            { label: '1/2', span: 'col-span-6' },
            { label: 'FULL', span: 'col-span-12' }
        ];
        return (
            <div className="mb-2 space-y-1.5 bg-black/60 p-2 rounded-xl border border-amber-500/40">
                <div className="flex items-center justify-between gap-1">
                    <span className="text-[9px] text-amber-400 font-black uppercase cursor-grab active:cursor-grabbing px-1">☰ Pomjeri</span>
                    <div className="flex gap-1">
                        {opcije.map(op => (
                            <button
                                key={op.span}
                                type="button"
                                onClick={() => promijeniSirinuPolja(listaIme, index, op.span)}
                                className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase transition-all ${trenutniSpan === op.span ? 'bg-amber-500 text-black shadow-md' : 'bg-theme-panel text-slate-400 hover:text-white border border-slate-700'}`}
                            >
                                {op.label}
                            </button>
                        ))}
                    </div>
                </div>
                <input
                    type="text"
                    value={polje.label || ''}
                    onChange={(e) => promijeniNazivPolja(listaIme, index, e.target.value)}
                    placeholder="Naziv polja..."
                    className="w-full p-1 bg-theme-card text-amber-300 text-[9px] font-black uppercase text-center rounded border border-amber-500/30 outline-none"
                />
            </div>
        );
    };

    return (
        <div className="p-4 max-w-7xl mx-auto space-y-6 animate-in fade-in pb-24 overflow-visible" style={{ fontFamily: saas.ui.font_family || 'inherit' }}>
            <PametniDialog {...dialog} />
            <MasterHeader header={header} setHeader={setHeader} onExit={onExit} color="text-indigo-500" user={user} modulIme="prijem" saas={saas} hideMasina={true} />

            {saas.isEditMode && (
                <div className="bg-theme-card/90 backdrop-blur-md p-6 rounded-2xl border-2 border-amber-500/50 mb-6 shadow-2xl space-y-4">
                    <div className="flex flex-wrap justify-between items-center border-b border-amber-500/20 pb-4 gap-2">
                        <div>
                            <h3 className="text-amber-500 font-black uppercase text-sm flex items-center gap-2">🛠️ Super God Mode - Napredni UI Editor</h3>
                            <p className="text-[10px] text-amber-300/80 font-bold mt-1">Ispod na svakom polju kliknite na [1/4], [1/3], [1/2] ili [FULL] da podesite širinu polja, ili prevucite polje mišem (☰) za promjenu redoslijeda!</p>
                        </div>
                        <button onClick={resetToThemeDefaults} className="text-[10px] bg-red-900/30 text-red-400 px-3 py-1.5 rounded-lg font-black uppercase border border-red-500/30 hover:bg-red-500 hover:text-white transition-colors">🧹 Očisti boje (Tema)</button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                        {/* Sekcija 1: Glavne Boje */}
                        <div className="space-y-3 p-3 bg-black/10 rounded-xl border border-theme-border shadow-inner">
                            <h4 className="text-[10px] text-amber-500 uppercase font-black">1. Glavne Boje</h4>
                            <label className="text-[9px] text-theme-muted uppercase flex items-center justify-between font-bold">Boja Kartice <input type="color" value={saas.ui.boja_kartice || '#ffffff'} onChange={e => saas.setUi({ ...saas.ui, boja_kartice: e.target.value })} className="w-6 h-6 rounded cursor-pointer border-none bg-transparent" /></label>
                            <label className="text-[9px] text-theme-muted uppercase flex items-center justify-between font-bold">Boja Glavnog Slova <input type="color" value={saas.ui.boja_slova || '#0f172a'} onChange={e => saas.setUi({ ...saas.ui, boja_slova: e.target.value })} className="w-6 h-6 rounded cursor-pointer border-none bg-transparent" /></label>
                            <label className="text-[9px] text-theme-muted uppercase flex items-center justify-between font-bold">Boja Akcenta <input type="color" value={saas.ui.boja_teksta || '#4f46e5'} onChange={e => saas.setUi({ ...saas.ui, boja_teksta: e.target.value })} className="w-6 h-6 rounded cursor-pointer border-none bg-transparent" /></label>
                        </div>

                        {/* Sekcija 2: Tipografija */}
                        <div className="space-y-3 p-3 bg-black/10 rounded-xl border border-theme-border shadow-inner">
                            <h4 className="text-[10px] text-amber-500 uppercase font-black">2. Tipografija (Font)</h4>
                            <select value={saas.ui.font_family || 'Inter, sans-serif'} onChange={e => saas.setUi({ ...saas.ui, font_family: e.target.value })} className="w-full bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none cursor-pointer font-bold">
                                <option value="Inter, sans-serif">Inter (Modern)</option>
                                <option value="Arial, sans-serif">Arial (Classic)</option>
                                <option value="'Courier New', monospace">Courier (Kasa/Terminal)</option>
                                <option value="'Times New Roman', serif">Times New Roman</option>
                            </select>
                            <label className="text-[9px] text-theme-muted uppercase font-bold mt-2 block">Veličina Glavnog Naslova</label>
                            <input type="number" value={saas.ui.velicina_naslova} onChange={e => saas.setUi({ ...saas.ui, velicina_naslova: e.target.value })} className="w-full bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none font-bold" />
                        </div>

                        {/* Sekcija 3: Labela */}
                        <div className="space-y-3 p-3 bg-black/10 rounded-xl border border-theme-border shadow-inner">
                            <h4 className="text-[10px] text-amber-500 uppercase font-black">3. Natpisi iznad polja</h4>
                            <div className="flex gap-2">
                                <input type="number" value={saas.ui.label_size || 9} onChange={e => saas.setUi({ ...saas.ui, label_size: e.target.value })} placeholder="Size px" className="w-1/2 min-w-0 bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none font-bold text-center" />
                                <select value={saas.ui.label_weight || '900'} onChange={e => saas.setUi({ ...saas.ui, label_weight: e.target.value })} className="w-1/2 min-w-0 bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none cursor-pointer font-bold">
                                    <option value="400">Normal</option><option value="700">Bold</option><option value="900">Black</option>
                                </select>
                            </div>
                            <label className="text-[9px] text-theme-muted uppercase flex items-center justify-between font-bold">Boja Natpisa <input type="color" value={saas.ui.label_color || '#64748b'} onChange={e => saas.setUi({ ...saas.ui, label_color: e.target.value })} className="w-6 h-6 rounded cursor-pointer border-none bg-transparent" /></label>
                        </div>

                        {/* Sekcija 4: Inputi */}
                        <div className="space-y-3 p-3 bg-black/10 rounded-xl border border-theme-border shadow-inner">
                            <h4 className="text-[10px] text-amber-500 uppercase font-black">4. Polja za Unos</h4>
                            <div className="flex gap-2 mb-2">
                                <input type="number" value={saas.ui.input_size || 12} onChange={e => saas.setUi({ ...saas.ui, input_size: e.target.value })} placeholder="Size px" className="w-1/2 min-w-0 bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none font-bold text-center" />
                                <select value={saas.ui.input_weight || '900'} onChange={e => saas.setUi({ ...saas.ui, input_weight: e.target.value })} className="w-1/2 min-w-0 bg-theme-panel text-theme-text border border-theme-border p-2 rounded text-xs outline-none cursor-pointer font-bold">
                                    <option value="400">Normal</option><option value="700">Bold</option><option value="900">Black</option>
                                </select>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                                <label className="text-[8px] text-theme-muted uppercase text-center font-bold">Tekst <input type="color" value={saas.ui.input_color || '#ffffff'} onChange={e => saas.setUi({ ...saas.ui, input_color: e.target.value })} className="w-full h-6 rounded cursor-pointer border-none mt-1" /></label>
                                <label className="text-[8px] text-theme-muted uppercase text-center font-bold">Pozadina <input type="color" value={saas.ui.input_bg || '#000000'} onChange={e => saas.setUi({ ...saas.ui, input_bg: e.target.value })} className="w-full h-6 rounded cursor-pointer border-none mt-1" /></label>
                                <label className="text-[8px] text-theme-muted uppercase text-center font-bold">Okvir <input type="color" value={saas.ui.input_border_color || '#334155'} onChange={e => saas.setUi({ ...saas.ui, input_border_color: e.target.value })} className="w-full h-6 rounded cursor-pointer border-none mt-1" /></label>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <div className="text-center mb-6">
                <h2 className="text-theme-accent font-black tracking-widest uppercase text-xl md:text-2xl drop-shadow-md flex items-center justify-center gap-3" style={{ color: saas.ui.boja_teksta || 'var(--theme-accent)' }}>
                    🌳 PRIJEM TRUPACA (Dužina u m, Prečnik u cm)
                </h2>
            </div>

            <div className="flex bg-theme-panel p-1.5 rounded-2xl border border-theme-border shadow-inner mb-6 mx-auto max-w-xl transition-colors">
                <button onClick={() => setTab('prijem')} className={`flex-1 py-3 md:py-4 rounded-xl text-[10px] md:text-xs uppercase font-black transition-all flex items-center justify-center gap-2 ${tab === 'prijem' ? 'bg-theme-accent text-white shadow-lg' : 'text-theme-muted hover:text-theme-text hover:bg-theme-card'}`}>📥 STANDARDNI PRIJEM</button>
                <button onClick={() => setTab('krojenje')} className={`flex-1 py-3 md:py-4 rounded-xl text-[10px] md:text-xs uppercase font-black transition-all flex items-center justify-center gap-2 ${tab === 'krojenje' ? 'bg-amber-600 text-white shadow-lg border border-amber-500' : 'text-theme-muted hover:text-theme-text hover:bg-theme-card'}`}>✂️ KROJENJE TRUPACA</button>
            </div>

            {tab === 'prijem' && (
                <div className="animate-in fade-in space-y-6">

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 overflow-visible">
                        <div className="lg:col-span-5 space-y-6 overflow-visible">
                            <div className="p-6 rounded-[var(--radius-box)] shadow-2xl transition-colors border border-theme-border backdrop-blur-[var(--glass-blur)] relative overflow-visible bg-theme-card" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                                <div className="text-center font-black relative mb-6 border-b border-theme-border pb-4">
                                    {saas.isEditMode ? (
                                        <input
                                            type="text"
                                            value={saas.ui.naslov_zaglavlja || ''}
                                            onChange={e => saas.setUi({ ...saas.ui, naslov_zaglavlja: e.target.value })}
                                            className="w-full p-2 bg-black/40 border border-amber-500/50 rounded-xl text-center text-amber-400 font-black uppercase text-xs outline-none"
                                        />
                                    ) : (
                                        <span className="uppercase tracking-widest flex items-center justify-center gap-2" style={{ color: saas.ui.boja_teksta || 'var(--theme-accent)', fontSize: `${saas.ui.velicina_naslova || 16}px` }}><span className="w-2 h-2 rounded-full bg-theme-accent"></span> {saas.ui.naslov_zaglavlja}</span>
                                    )}
                                </div>

                                {/* 🟢 12-KOLONSKA SIMETRIČNA MREŽA ZA ZAGLAVLJE OTPREMNICE (1/4, 1/3, 1/2, FULL) */}
                                <div className="grid grid-cols-12 gap-3.5 relative overflow-visible items-end">
                                    {aktivnaPoljaZaglavlja.map((polje, index) => {
                                        const cistSpan = normalizujSpan12(polje.span);
                                        return (
                                            <div
                                                key={polje.id}
                                                className={`relative ${cistSpan} min-w-0 transition-all overflow-visible ${saas.isEditMode ? 'p-2 rounded-2xl border-2 border-dashed border-amber-500/60 bg-amber-950/10' : ''}`}
                                                style={{ zIndex: 50 - index }}
                                                draggable={saas.isEditMode}
                                                onDragStart={(e) => handleDragStart(e, index, 'polja_zaglavlje')}
                                                onDragEnter={(e) => handleDragEnter(e, index)}
                                                onDragEnd={() => handleDrop('polja_zaglavlje')}
                                                onDragOver={(e) => e.preventDefault()}
                                            >
                                                {saas.isEditMode ? (
                                                    renderGodModeKontrolePolja('polja_zaglavlje', polje, index)
                                                ) : (
                                                    polje.label && <label className="block mb-1.5 ml-1 uppercase transition-colors truncate" style={labelStyle}>{polje.label}</label>
                                                )}
                                                <div className={`h-12 w-full min-w-0 overflow-visible ${saas.isEditMode ? 'opacity-70 pointer-events-none' : ''}`}>
                                                    {renderPolje(polje, pHeader, updateHeader)}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {!saas.isEditMode && (
                                    <div className="mt-5 pt-4 border-t border-theme-border flex gap-2.5">
                                        <button
                                            type="button"
                                            data-testid="prijem-open-fokus-btn"
                                            onClick={() => otvoriFokusUnosTrupaca(false)}
                                            className="flex-1 py-3.5 px-4 rounded-2xl bg-theme-accent text-white font-black text-xs uppercase tracking-wider shadow-lg hover:opacity-90 transition-all flex items-center justify-center gap-2"
                                        >
                                            🚀 {listaPrijema.length > 0 ? `Nastavi unos trupaca (${listaPrijema.length})` : 'Započni unos trupaca'}
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="prijem-open-fokus-cam-btn"
                                            onClick={() => otvoriFokusUnosTrupaca(true)}
                                            title="Otvori brzi unos i odmah pokreni kameru"
                                            className="shrink-0 w-14 py-3.5 rounded-2xl bg-theme-panel border-2 border-theme-accent/50 text-theme-text hover:bg-theme-accent hover:text-white font-black text-xl transition-all flex items-center justify-center shadow-md"
                                        >
                                            📷
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="lg:col-span-7 space-y-6 overflow-visible">
                            {saas.isEditMode ? (
                                <div className="p-6 md:p-8 rounded-[var(--radius-box)] shadow-[0_0_40px_rgba(0,0,0,0.1)] border border-theme-accent/30 backdrop-blur-[var(--glass-blur)] relative overflow-visible group bg-theme-card transition-colors" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-theme-accent to-transparent opacity-50"></div>
                                    <input
                                        type="text"
                                        value={saas.ui.naslov_skenera || ''}
                                        onChange={e => saas.setUi({ ...saas.ui, naslov_skenera: e.target.value })}
                                        className="w-full p-2 mb-4 bg-black/40 border border-amber-500/50 rounded-xl text-center text-amber-400 font-black uppercase text-xs outline-none"
                                    />
                                    <div className="grid grid-cols-12 gap-3.5 relative mb-2 overflow-visible items-end">
                                        {aktivnaPoljaUnosa.map((polje, index) => {
                                            const cistSpan = normalizujSpan12(polje.span);
                                            return (
                                                <div
                                                    key={polje.id}
                                                    className="relative col-span-6 p-2 rounded-2xl border-2 border-dashed border-amber-500/60 bg-amber-950/10"
                                                    style={{ zIndex: 50 - index }}
                                                    draggable={saas.isEditMode}
                                                    onDragStart={(e) => handleDragStart(e, index, 'polja_unos')}
                                                    onDragEnter={(e) => handleDragEnter(e, index)}
                                                    onDragEnd={() => handleDrop('polja_unos')}
                                                    onDragOver={(e) => e.preventDefault()}
                                                >
                                                    {renderGodModeKontrolePolja('polja_unos', polje, index)}
                                                    <div className="h-12 w-full min-w-0 opacity-70 pointer-events-none">
                                                        {renderPolje(polje, form, (key, val) => setForm(prev => ({ ...prev, [key]: val })))}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <div className="p-6 md:p-8 rounded-[var(--radius-box)] shadow-[0_0_40px_rgba(0,0,0,0.1)] border border-theme-accent/30 backdrop-blur-[var(--glass-blur)] relative overflow-hidden bg-theme-card transition-colors flex flex-col justify-between gap-5" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-theme-accent to-transparent opacity-60"></div>

                                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme-border pb-4">
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-widest text-theme-accent block">
                                                ⚡ Fokusni režim bez skrolanja
                                            </span>
                                            <h3 className="text-base md:text-lg font-black uppercase text-theme-text mt-0.5">
                                                {saas.ui.naslov_skenera || 'SKENIRAJ QR KOD TRUPCA'}
                                            </h3>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="px-3 py-1.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text">
                                                {listaPrijema.length} kom • {formatBrojBHS(listaPrijema.reduce((s, t) => s + parseFloat(t.kontrolna_zapremina || t.zapremina || 0), 0), 2, { minDecimale: 2 })} m³
                                            </span>
                                        </div>
                                    </div>

                                    <div
                                        onClick={() => otvoriFokusUnosTrupaca(false)}
                                        className="cursor-pointer group bg-theme-panel hover:border-theme-accent border-2 border-dashed border-theme-accent/45 rounded-2xl p-5 transition-all flex flex-col sm:flex-row items-center justify-between gap-4 shadow-inner"
                                    >
                                        <div className="text-center sm:text-left">
                                            <p className="text-sm font-black uppercase text-theme-text group-hover:text-theme-accent transition-colors">
                                                {pHeader.otpremnica_broj
                                                    ? `Otpremnica ${pHeader.otpremnica_broj} spremna za skeniranje`
                                                    : ' prvo popunite Šumariju i Broj otpremnice lijevo'}
                                            </p>
                                            <p className="text-[11px] text-theme-muted font-bold mt-1">
                                                Otvara skočni radni ekran prilagođen telefonu (QR sken → mjere → Dodaj trupac na jednom ekranu bez skrolanja).
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); otvoriFokusUnosTrupaca(false); }}
                                                className="flex-1 sm:flex-none px-5 py-3.5 rounded-xl bg-theme-accent text-white font-black text-xs uppercase tracking-wider shadow-lg hover:opacity-90 transition-all"
                                            >
                                                🚀 Otvori unos
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); otvoriFokusUnosTrupaca(true); }}
                                                className="px-4 py-3.5 rounded-xl bg-theme-card border border-theme-accent/40 text-xl hover:bg-theme-accent hover:text-white transition-all shadow-md"
                                                title="Odmah pokreni QR kameru"
                                            >
                                                📷
                                            </button>
                                        </div>
                                    </div>

                                    {listaPrijema.length > 0 && (
                                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                            <span className="text-[10px] font-black uppercase text-theme-muted">
                                                Zadnji uneseni: <span className="text-theme-accent">{listaPrijema[0]?.id}</span> ({listaPrijema[0]?.kontrolna_zapremina || listaPrijema[0]?.zapremina} m³) • Klikni bilo koji trupac ispod za izmjenu
                                            </span>
                                            <button
                                                type="button"
                                                onClick={zakljuciOtpremnicu}
                                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] uppercase tracking-wider shadow-md transition-all"
                                            >
                                                🏁 Zaključi otpremnicu ({listaPrijema.length})
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {pHeader.otpremnica_broj && (
                        <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-[var(--radius-box)] border border-theme-border shadow-xl animate-in fade-in transition-colors" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                            <div className="flex flex-col md:flex-row justify-between items-center mb-6 px-2 border-b border-theme-border pb-4 gap-4">
                                <div>
                                    <span className="text-[10px] text-theme-muted uppercase font-black tracking-widest block">Otpremnica: <span className="text-theme-accent text-sm">{pHeader.otpremnica_broj}</span></span>
                                    <span className="text-xs text-theme-text font-black mt-1 block">Ukupno trupaca: {listaPrijema.length} kom ({listaPrijema.reduce((s, t) => s + parseFloat(t.kontrolna_zapremina || t.zapremina || 0), 0).toFixed(2)} m³)</span>
                                </div>
                                <button onClick={zakljuciOtpremnicu} disabled={listaPrijema.length === 0} className={`w-full md:w-auto px-8 py-4 text-white font-black rounded-xl text-xs uppercase shadow-lg transition-all ${listaPrijema.length === 0 ? 'bg-slate-500 opacity-50 cursor-not-allowed' : 'bg-theme-accent hover:opacity-80'}`}>🏁 ZAKLJUČI OTPREMNICU</button>
                            </div>

                            <div className="space-y-3 max-h-[500px] overflow-y-auto mb-4 custom-scrollbar pr-2">
                                {listaPrijema.length === 0 && <div className="text-center p-8 border-2 border-dashed border-theme-border rounded-2xl text-theme-muted font-bold uppercase tracking-widest text-xs bg-theme-panel">Nema skeniranih trupaca za ovu otpremnicu.</div>}
                                {listaPrijema.map(t => (
                                    <div key={t.id} onClick={() => pokreniIzmjenuTrupca(t)} className={`cursor-pointer flex flex-col p-5 bg-theme-panel border rounded-2xl shadow-md transition-all hover:scale-[1.01] hover:border-theme-accent/50 ${t.kontrolna_zapremina ? 'border-amber-500/50 bg-amber-500/10' : 'border-theme-border'} ${scan.toUpperCase() === t.id ? 'ring-2 ring-amber-500 bg-theme-card' : ''}`}>
                                        <div className="flex justify-between items-start gap-3">
                                            <div className="min-w-0 flex-1">
                                                <div className="text-sm text-theme-text font-black flex flex-wrap items-center gap-2">
                                                    <span className="text-theme-accent text-lg drop-shadow-md">{t.id}</span>
                                                    <span className="text-theme-text text-[10px] bg-theme-card px-3 py-1 rounded-lg border border-theme-border shadow-inner">Pločica: {t.broj_plocice || '-'}</span>
                                                    {t.kontrolna_zapremina && <span className="text-[8px] bg-amber-500 text-white px-2 py-0.5 rounded uppercase font-black tracking-widest">Kontrola</span>}
                                                </div>
                                                <div className="text-[10px] text-theme-muted uppercase mt-2 font-bold tracking-widest">
                                                    {t.vrsta} | Klasa {t.klasa} | Papir: L: {t.duzina} m, Ø: {t.promjer} cm
                                                    {t.kontrolna_duzina && <span className="text-amber-500 ml-2 block sm:inline mt-1 sm:mt-0">| Stvarno: L: {t.kontrolna_duzina} m, Ø: {t.kontrolni_promjer} cm</span>}
                                                </div>
                                            </div>
                                            <div className="text-right flex flex-col items-end shrink-0">
                                                <div className="text-2xl text-theme-text font-black drop-shadow-md">{t.kontrolna_zapremina ? t.kontrolna_zapremina : t.zapremina} <span className="text-sm text-theme-accent">m³</span></div>
                                                <button onClick={(e) => obrisiTrupacSaPrijema(t, e)} className="text-[10px] text-red-500 uppercase font-black hover:text-white bg-red-500/10 hover:bg-red-600 px-4 py-1.5 rounded-lg mt-2 transition-all shadow-sm">Obriši ×</button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 2: KROJENJE TRUPACA */}
            {tab === 'krojenje' && (
                <div className="animate-in slide-in-from-right space-y-6 max-w-4xl mx-auto">

                    <div className="bg-theme-card p-6 md:p-8 rounded-[var(--radius-box)] border-2 border-amber-500/50 shadow-xl transition-colors" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                        <div className="text-center font-black relative mb-6 border-b border-theme-border pb-4">
                            <span className="text-amber-500 uppercase tracking-widest flex items-center justify-center gap-2 text-xl"><span className="w-2 h-2 rounded-full bg-amber-500"></span> 1. SKENIRAJ ORIGINALNI TRUPAC (MAJKU)</span>
                        </div>

                        <div className="flex bg-theme-panel border-2 border-amber-500/40 rounded-2xl overflow-hidden shadow-inner focus-within:border-amber-500 transition-all h-20 mb-6 w-full">
                            <input value={krojenjeScan} onChange={e => handleKrojenjeScanInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleKrojenjeScanInput(krojenjeScan, true) }} className="flex-1 min-w-0 px-6 bg-transparent text-xl md:text-2xl text-center text-amber-500 outline-none uppercase placeholder:text-theme-muted/50 font-black tracking-widest" placeholder="SKENIRAJ ILI UKUCAJ ID..." />
                            <button onClick={() => { setScanTarget('krojenje_majka'); setIsScanning(true); }} className="shrink-0 px-8 bg-amber-500/10 text-amber-500 font-black hover:bg-amber-500 hover:text-white transition-colors text-2xl flex items-center justify-center shadow-lg border-l border-amber-500/30">📷</button>
                        </div>

                        {majkaTrupac && (
                            <div className="bg-theme-panel p-5 rounded-2xl border border-theme-border shadow-inner relative overflow-hidden animate-in zoom-in-95">
                                <div className="absolute -right-5 -top-5 text-8xl opacity-10">🪵</div>
                                <div className="flex justify-between items-start border-b border-theme-border pb-3 mb-3 relative z-10">
                                    <div><span className="text-[9px] text-theme-muted uppercase font-black tracking-widest block mb-1">Pronađen Trupac</span><h3 className="text-2xl text-theme-text font-black drop-shadow-md">{majkaTrupac.id}</h3></div>
                                    <div className="text-right"><span className="text-[9px] text-theme-muted uppercase font-black tracking-widest block mb-1">{majkaTrupac.kontrolna_zapremina ? 'Stvarna (Kontrolna) Zapremina' : 'Izvorna Zapremina'}</span><h3 className="text-2xl text-emerald-500 font-black drop-shadow-md">{parseFloat(majkaTrupac.kontrolna_zapremina || majkaTrupac.zapremina || 0).toFixed(3)} <span className="text-xs">m³</span></h3></div>
                                </div>
                                <div className="flex flex-wrap gap-4 text-xs font-bold text-theme-muted uppercase tracking-widest relative z-10">
                                    <span>{majkaTrupac.vrsta}</span> | <span>Klasa: {majkaTrupac.klasa}</span> | <span>Dužina: {majkaTrupac.kontrolna_duzina || majkaTrupac.duzina} m</span> | <span>Prečnik: Ø {majkaTrupac.kontrolni_promjer || majkaTrupac.promjer} cm</span>
                                </div>
                            </div>
                        )}
                    </div>

                    {majkaTrupac && (
                        <div className="bg-theme-card p-6 md:p-8 rounded-[var(--radius-box)] border border-theme-border shadow-2xl animate-in slide-in-from-bottom transition-colors" style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
                            <div className="text-center font-black relative mb-6 border-b border-theme-border pb-4 flex flex-wrap justify-between items-center gap-3">
                                <span className="text-amber-500 uppercase tracking-widest flex items-center gap-2 text-lg"><span className="w-2 h-2 rounded-full bg-amber-500"></span> 2. KROJENJE (NOVI KOMADI)</span>
                                <div className="flex items-center gap-3">
                                    <label className="text-[10px] text-theme-muted uppercase tracking-widest">Na koliko komada siječeš?</label>
                                    <select value={brojDjece} onChange={e => setBrojDjece(parseInt(e.target.value))} className="bg-theme-panel text-amber-500 font-black text-lg px-3 py-1 rounded-xl outline-none border border-theme-border cursor-pointer shadow-inner">
                                        {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-4 mb-6">
                                {djecaTrupci.map((dj, idx) => (
                                    <div key={idx} className="bg-theme-panel p-4 rounded-2xl border border-theme-border shadow-md flex flex-col md:flex-row gap-4 items-center">
                                        <div className="bg-amber-500/10 text-amber-500 w-8 h-8 flex items-center justify-center rounded-full font-black text-xs shrink-0 border border-amber-500/30">{idx + 1}</div>
                                        <div className="flex-1 w-full min-w-0 relative">
                                            <label className="text-[8px] text-theme-muted uppercase block mb-1 font-black tracking-widest ml-1">QR KOD (Nova Pločica)</label>
                                            <input type="text" value={dj.id} onChange={e => { const arr = [...djecaTrupci]; arr[idx].id = e.target.value.toUpperCase(); setDjecaTrupci(arr); }} className="w-full min-w-0 p-3 bg-theme-card border border-theme-border rounded-xl text-theme-text font-black outline-none focus:border-amber-500 text-center uppercase shadow-inner" placeholder="SKENIRAJ ILI UKUCAJ..." />
                                        </div>
                                        <div className="w-full md:w-32 min-w-0 relative">
                                            <label className="text-[8px] text-theme-muted uppercase block mb-1 font-black tracking-widest ml-1">Dužina (m)</label>
                                            <input type="number" value={dj.duzina} onChange={e => { const arr = [...djecaTrupci]; arr[idx].duzina = e.target.value; setDjecaTrupci(arr); }} className="w-full min-w-0 p-3 bg-theme-card border border-theme-border rounded-xl text-amber-500 font-black outline-none focus:border-amber-500 text-center text-lg shadow-inner [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" />
                                        </div>
                                        <div className="w-full md:w-32 min-w-0 relative">
                                            <label className="text-[8px] text-theme-muted uppercase block mb-1 font-black tracking-widest ml-1">Prečnik (cm)</label>
                                            <input type="number" value={dj.promjer} onChange={e => { const arr = [...djecaTrupci]; arr[idx].promjer = e.target.value; setDjecaTrupci(arr); }} className="w-full min-w-0 p-3 bg-theme-card border border-theme-border rounded-xl text-amber-500 font-black outline-none focus:border-amber-500 text-center text-lg shadow-inner [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" />
                                        </div>
                                        <div className="w-full md:w-28 text-center bg-theme-card p-2 rounded-xl border border-theme-border shrink-0">
                                            <span className="text-[8px] text-theme-muted uppercase block mb-0.5 font-black">Zapremina (m³)</span>
                                            <span className="text-sm font-black text-emerald-500">{calcVol(dj.duzina, dj.promjer).toFixed(3)} m³</span>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="bg-theme-panel p-6 rounded-2xl border-2 border-dashed border-theme-border mb-6">
                                <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
                                    <div className="flex items-center gap-3">
                                        <span className="text-3xl">🪚</span>
                                        <div>
                                            <p className="text-[10px] text-theme-muted uppercase font-black tracking-widest">Kalo / Ostatak Prilikom Rezanja</p>
                                            <p className={`text-2xl font-black mt-1 drop-shadow-md ${kaloVolume > 0 ? 'text-orange-500' : 'text-slate-400'}`}>{kaloVolume.toFixed(3)} <span className="text-xs">m³</span></p>
                                        </div>
                                    </div>

                                    {kaloVolume > 0 && (
                                        <div className="bg-theme-card p-3 rounded-xl border border-theme-border flex flex-wrap items-center gap-3">
                                            <label className="text-[9px] text-theme-muted uppercase font-black tracking-widest cursor-pointer flex items-center gap-2">
                                                <input type="checkbox" checked={dodajKaloKaoTrupac} onChange={e => setDodajKaloKaoTrupac(e.target.checked)} className="w-4 h-4 accent-orange-500" />
                                                Zaduži ostatak na lager
                                            </label>
                                            {dodajKaloKaoTrupac && (
                                                <input type="text" value={kaloPlocica} onChange={e => setKaloPlocica(e.target.value.toUpperCase())} className="w-36 p-2 bg-theme-panel border border-orange-500/50 rounded-lg text-orange-500 text-xs text-center uppercase font-black outline-none shadow-inner" placeholder="QR ZA KALO..." />
                                            )}
                                        </div>
                                    )}
                                </div>
                                <p className="text-[9px] text-theme-muted uppercase font-bold tracking-widest text-center">Ukupna vrijednost "Majke" bit će prenesena na novonastale komade srazmjerno njihovoj kubikaži.</p>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-4">
                                <button onClick={() => { setMajkaTrupac(null); setBrojDjece(2); setDjecaTrupci([]); }} className="flex-1 py-4 bg-theme-panel text-theme-muted font-black rounded-xl uppercase hover:bg-slate-500 hover:text-white transition-all border border-theme-border text-xs tracking-widest">✕ ODUSTANI</button>
                                <button onClick={izvrsiKrojenje} className="flex-[2] py-4 bg-amber-600 text-white font-black rounded-xl uppercase shadow-lg hover:bg-amber-500 transition-all text-xs tracking-widest hover:scale-[1.02] border border-amber-500">✂️ ZAVRŠI KROJENJE I ZADUŽI</button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {fokusUnosOpen && !saas.isEditMode && typeof document !== 'undefined' && createPortal(
                <div
                    data-testid="prijem-fokus-modal"
                    onClick={(e) => { if (e.target === e.currentTarget) setFokusUnosOpen(false); }}
                    className="fixed inset-0 z-[1200] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                >
                    <div
                        className="bg-theme-card text-theme-text w-full max-w-[480px] max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] rounded-2xl sm:rounded-3xl border-2 border-theme-accent/60 shadow-2xl flex flex-col overflow-hidden"
                        style={{ backgroundColor: saas.ui.boja_kartice || undefined, fontFamily: saas.ui.font_family || 'inherit' }}
                    >
                        {/* 1. KOMPAKTNA GORNJA TRAKA OTPREMNICE (SHRINK-0) */}
                        <div className="shrink-0 px-3.5 py-2.5 bg-theme-panel border-b border-theme-border flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs font-black uppercase text-theme-accent truncate">
                                        📋 {pHeader.otpremnica_broj || 'OTPREMNICA'}
                                    </span>
                                    <span className="text-[10px] font-bold text-theme-muted truncate">
                                        • {pHeader.sumarija}{pHeader.odjel ? ` (${pHeader.odjel})` : ''}
                                    </span>
                                </div>
                                <div className="text-[10px] font-black text-emerald-400">
                                    Uneseno: {listaPrijema.length} kom • {formatBrojBHS(listaPrijema.reduce((s, t) => s + parseFloat(t.kontrolna_zapremina || t.zapremina || 0), 0), 2, { minDecimale: 2 })} m³
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                {listaPrijema.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={zakljuciOtpremnicu}
                                        className="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] uppercase tracking-wider shadow"
                                    >
                                        🏁 Zaključi
                                    </button>
                                )}
                                <button
                                    type="button"
                                    data-testid="prijem-fokus-close"
                                    onClick={() => setFokusUnosOpen(false)}
                                    aria-label="Zatvori prozor unosa trupaca"
                                    className="w-9 h-9 rounded-xl bg-theme-card border border-theme-border text-theme-muted hover:text-white hover:bg-red-600 font-black text-sm flex items-center justify-center transition-colors"
                                >
                                    ✕
                                </button>
                            </div>
                        </div>

                        {/* POTVRDA ZADNJEG UNOSA BEZ NAPUŠTANJA PROZORA */}
                        {zadnjiDodaniTrupac && (
                            <div className="shrink-0 px-3.5 py-1.5 bg-emerald-950/60 border-b border-emerald-500/30 flex items-center justify-between text-[10px] font-black text-emerald-300">
                                <span>
                                    ✅ {zadnjiDodaniTrupac.isUpdate ? 'Izmijenjen' : 'Dodan'}: {zadnjiDodaniTrupac.id} (Pločica: {zadnjiDodaniTrupac.plocica}) — {zadnjiDodaniTrupac.m3} m³
                                </span>
                                <span className="text-emerald-400/80 font-mono">{zadnjiDodaniTrupac.vrijeme}</span>
                            </div>
                        )}

                        {/* 2. SREDNJI RADNI DIO — JEDNAK IZGLED I PRILAGODLJIV SVAKOM EKRANU BEZ ODSIJECANJA */}
                        <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 flex flex-col gap-2.5 custom-scrollbar">
                            {/* QR SKENER TRAKA */}
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="text-[9px] font-black uppercase tracking-widest text-theme-accent">
                                        {isEditingTrupac ? `✏️ Uređivanje trupca: ${scan.toUpperCase()}` : '1. QR Kod / ID Trupca'}
                                    </label>
                                    {isEditingTrupac && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setScan('');
                                                setForm(prev => ({ ...prev, broj_plocice: '', redni_broj: '', duzina: '', promjer: '', isKontrola: false, kontrolna_duzina: '', kontrolni_promjer: '' }));
                                                setTimeout(() => refs.scan.current?.focus(), 60);
                                            }}
                                            className="text-[9px] font-black uppercase text-amber-400 hover:underline"
                                        >
                                            + Novi trupac
                                        </button>
                                    )}
                                </div>
                                <div className="flex bg-theme-panel border-2 border-theme-accent/50 rounded-xl overflow-hidden shadow-inner focus-within:border-theme-accent h-12 w-full">
                                    <input
                                        ref={refs.scan}
                                        value={scan}
                                        onChange={e => handleScanInput(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleScanInput(scan, true); } }}
                                        className="flex-1 w-full min-w-0 px-3 bg-transparent text-center outline-none uppercase placeholder:text-theme-muted/40 tracking-widest text-lg font-black"
                                        style={scannerStyle}
                                        placeholder="ČEKAM SKEN..."
                                    />
                                    <button
                                        type="button"
                                        onClick={() => { setScanTarget('unos'); setIsScanning(true); }}
                                        aria-label="Skeniraj QR kamerom"
                                        className="shrink-0 w-14 bg-theme-accent text-white font-black hover:opacity-85 transition-colors text-xl flex items-center justify-center border-l border-theme-accent/50"
                                    >
                                        📷
                                    </button>
                                </div>
                            </div>

                            {/* KOMPAKTNA MREŽA POLJA TRUPCA (2x2 + VELIKE MJERE) */}
                            <div className="grid grid-cols-12 gap-2 items-start">
                                {aktivnaPoljaUnosa.map((polje) => (
                                    <div key={polje.id} className="col-span-6 min-w-0">
                                        {polje.label && (
                                            <label className="block mb-1 text-center uppercase truncate" style={labelStyle}>
                                                {polje.label}
                                            </label>
                                        )}
                                        <div className="w-full min-w-0">
                                            {renderPolje(polje, form, (key, val) => setForm(prev => ({ ...prev, [key]: val })))}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* ZAPREMINA (PAPIR) + KOMPAKTNI PREKIDAČ ZA KONTROLU U ISTOM REDU */}
                            <div className="flex items-center justify-between gap-2 bg-theme-panel px-3.5 py-2.5 rounded-xl border border-theme-border shadow-inner">
                                <div>
                                    <span className="text-[9px] text-theme-muted uppercase font-black block leading-none">Papir (m³)</span>
                                    <span className="text-xl text-theme-accent font-black font-mono leading-tight">
                                        {calculatedZapremina} <span className="text-xs">m³</span>
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setForm({ ...form, isKontrola: !form.isKontrola })}
                                    className={`px-3 py-2 rounded-xl uppercase text-[10px] font-black tracking-wider border transition-all flex items-center gap-1.5 ${form.isKontrola ? 'bg-amber-600 border-amber-400 text-white shadow' : 'bg-theme-card border-theme-border text-theme-muted hover:text-theme-text'}`}
                                >
                                    ⚖️ {form.isKontrola ? 'Kontrola UKLJ.' : 'Kontrola'}
                                </button>
                            </div>

                            {/* KONTROLNO MJERENJE (OTVARA SE SAMO PO POTREBI) */}
                            {form.isKontrola && (
                                <div className="p-2.5 bg-amber-900/15 border border-amber-500/40 rounded-xl grid grid-cols-12 gap-2 items-end animate-in fade-in">
                                    <div className="col-span-4 min-w-0">
                                        <label className="text-[8px] text-amber-400 uppercase block mb-0.5 font-black text-center truncate">Stvarna L (m)</label>
                                        <input type="number" min="0.1" step="0.1" value={form.kontrolna_duzina} onChange={e => setForm({ ...form, kontrolna_duzina: e.target.value })} className="w-full h-10 p-2 bg-theme-panel border border-amber-500/40 rounded-lg text-amber-400 outline-none text-center text-sm font-black [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" />
                                    </div>
                                    <div className="col-span-4 min-w-0">
                                        <label className="text-[8px] text-amber-400 uppercase block mb-0.5 font-black text-center truncate">Stvarni Ø (cm)</label>
                                        <input type="number" min="1" step="1" value={form.kontrolni_promjer} onChange={e => setForm({ ...form, kontrolni_promjer: e.target.value })} className="w-full h-10 p-2 bg-theme-panel border border-amber-500/40 rounded-lg text-amber-400 outline-none text-center text-sm font-black [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" />
                                    </div>
                                    <div className="col-span-4 text-right bg-theme-panel px-2.5 py-1.5 rounded-lg border border-amber-500/30">
                                        <span className="text-[8px] text-amber-400 uppercase font-black block leading-none">Stvarno</span>
                                        <span className="text-sm text-amber-400 font-black font-mono">{calculatedKontrolnaZapremina} m³</span>
                                    </div>
                                </div>
                            )}

                            {((form.duzina !== '' && Number(form.duzina) <= 0) || (form.promjer !== '' && Number(form.promjer) <= 0) || (form.isKontrola && ((form.kontrolna_duzina !== '' && Number(form.kontrolna_duzina) <= 0) || (form.kontrolni_promjer !== '' && Number(form.kontrolni_promjer) <= 0)))) && (
                                <div data-testid="prijem-validation-alert" className="p-2 rounded-xl bg-red-950/50 border border-red-500 text-red-300 text-[11px] font-black text-center">
                                    ⚠️ Dužina (m) i prečnik (cm) moraju biti veći od 0!
                                </div>
                            )}
                        </div>

                        {/* 3. FIKSNO DNO SA GLAVNIM DUGMETOM — UVIJEK VIDLJIVO BEZ SKROLANJA (SHRINK-0) */}
                        <div className="shrink-0 p-3 bg-theme-panel border-t border-theme-border">
                            <button
                                ref={refs.btn_dodaj}
                                type="button"
                                disabled={
                                    (form.duzina !== '' && (isNaN(Number(form.duzina)) || Number(form.duzina) <= 0)) ||
                                    (form.promjer !== '' && (isNaN(Number(form.promjer)) || Number(form.promjer) <= 0)) ||
                                    (form.isKontrola && ((form.kontrolna_duzina !== '' && Number(form.kontrolna_duzina) <= 0) || (form.kontrolni_promjer !== '' && Number(form.kontrolni_promjer) <= 0)))
                                }
                                onClick={snimiTrupac}
                                className={`w-full py-4 text-white font-black rounded-2xl uppercase shadow-xl hover:opacity-95 active:scale-[0.99] transition-all text-xs sm:text-sm tracking-widest disabled:opacity-40 disabled:cursor-not-allowed ${isEditingTrupac ? 'bg-amber-600 border border-amber-400' : 'bg-theme-accent border border-transparent'}`}
                            >
                                {isEditingTrupac ? '✅ SAČUVAJ IZMJENE TRUPCA' : '➕ DODAJ NA OTPREMNICU'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {isScanning && <ScannerOverlay onScan={(text) => {
                if (scanTarget === 'krojenje_majka') handleKrojenjeScanInput(text, true);
                else handleScanInput(text, true);
                setIsScanning(false);
            }} onClose={() => setIsScanning(false)} />}
        </div>
    );
}
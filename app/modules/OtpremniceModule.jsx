"use client";
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase, formatDbError } from '../utils/supabaseClient';
import { preracunajKolicinu } from '../utils/mjereHelpers';
import MasterHeader from '../components/MasterHeader';
import MasterSearch, { normalizujZaPretragu } from '../components/MasterSearch';
import PametniDialog from '../components/PametniDialog';
import ScannerOverlay from '../components/ScannerOverlay';
import DatumInput from '../components/DatumInput';
import SettingsModule from './SettingsModule';
import { printDokument } from '../utils/printHelpers';
import { izracunajKarticuKupca, mozeUredjivatiKreditniLimit, DOZVOLA_KREDITNI_LIMIT } from '../utils/kupacKreditHelpers';
import { posaljiDokumentWhatsApp, posaljiDokumentEmail } from '../utils/shareHelpers';
import {
    POTVRDE_MODUL_KEY,
    DOZVOLA_POTVRDA_OTPREMNICE,
    mozePotvrditiOtpremnicuInterno,
    izgradiUrlDigitalnePotvrde,
    kljucPotvrdeDokumenta,
} from '../utils/digitalnaPotvrdaHelpers';
import PotvrdaDokazModal from '../components/PotvrdaDokazModal';
import { ucitajFscPostavke, generisiFscPdfHtml, izracunajFscEudrZaOtpremnicu, izracunajTezinuTereta, GUSTOCA_DRVETA_KG_M3 } from '../utils/ekoFscHelpers';
import { escapeHtml, formatBrojBHS } from '../utils/dateHelpers';
import { useSaaS } from '../utils/useSaaS';
import { toast } from 'sonner';

function OTP_SearchableNalog({ nalozi, ponude, value, onChange, onScanClick }) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState(value || '');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const wrapperRef = useRef(null);

    useEffect(() => { setSearch(value || ''); }, [value]);
    useEffect(() => { setSelectedIndex(0); }, [search]);

    useEffect(() => {
        function handleClickOutside(event) {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const kombinovanaLista = useMemo(() => {
        const rnList = (nalozi || []).map(n => ({ id: n.id, kupac_naziv: n.kupac_naziv, status: n.status, tip: 'RADNI NALOG' }));
        const ponList = (ponude || []).map(p => ({ id: p.id, kupac_naziv: p.kupac_naziv, status: p.status, tip: 'PONUDA' }));
        return [...rnList, ...ponList];
    }, [nalozi, ponude]);

    const q = normalizujZaPretragu(search);
    const tokeni = q ? q.split(/\s+/).filter(Boolean) : [];
    const filtered = kombinovanaLista.filter(item => {
        if (tokeni.length === 0) return true;
        const hay = normalizujZaPretragu(`${item.id || ''} ${item.kupac_naziv || ''} ${item.status || ''} ${item.tip || ''}`);
        return tokeni.every(t => hay.includes(t));
    });

    const handleKeyDown = (e) => {
        if (!open) {
            if (e.key === 'ArrowDown') setOpen(true);
            else if (e.key === 'Enter' && search) { onChange(search, true); setOpen(false); }
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex(prev => (prev < filtered.length - 1 ? prev + 1 : prev));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex(prev => (prev > 0 ? prev - 1 : 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (filtered.length > 0 && filtered[selectedIndex]) {
                const sel = filtered[selectedIndex];
                onChange(sel.id, true);
                setSearch(sel.id);
                setOpen(false);
            } else if (search) {
                onChange(search, true);
                setOpen(false);
            }
        } else if (e.key === 'Escape') {
            setOpen(false);
        }
    };

    return (
        <div ref={wrapperRef} data-ds="dropdown-field" className="relative font-black w-full flex bg-theme-panel border-2 border-orange-500 rounded-xl overflow-visible focus-within:border-orange-400 transition-all shadow-inner min-h-[45px]">
            <input
                data-ds="dropdown-input"
                value={search}
                onFocus={() => setOpen(true)}
                onClick={() => setOpen(true)}
                onChange={e => { setSearch(e.target.value); setOpen(true); onChange(e.target.value, false); }}
                onKeyDown={handleKeyDown}
                placeholder="Skeniraj ili upiši broj Radnog Naloga / Ponude / Kupca..."
                className="flex-1 min-w-0 p-4 bg-transparent text-sm text-theme-text outline-none uppercase font-black tracking-widest relative z-10"
            />
            <button type="button" onClick={onScanClick} className="shrink-0 px-6 bg-orange-600 text-white text-xl hover:bg-orange-500 transition-all border-l border-orange-500/50 relative z-10">📷</button>
            {open && (
                <div data-ds="dropdown-menu" className="absolute top-full left-0 z-[100] w-full mt-2 bg-theme-panel border border-theme-border rounded-xl shadow-2xl max-h-60 overflow-y-auto text-left custom-scrollbar">
                    {filtered.length === 0 && <div className="p-3 text-xs text-slate-500 text-center italic">Nema rezultata...</div>}
                    {filtered.slice(0, 60).map((item, idx) => (
                        <div
                            key={item.id}
                            data-ds="dropdown-item"
                            data-ds-selected={idx === selectedIndex ? 'true' : 'false'}
                            onMouseDown={(e) => { e.preventDefault(); onChange(item.id, true); setSearch(item.id); setOpen(false); }}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            className={`p-3 border-b border-theme-border cursor-pointer transition-colors ${idx === selectedIndex ? 'bg-orange-600 text-white' : 'hover:bg-theme-card text-theme-text'}`}
                        >
                            <div className="flex justify-between items-center">
                                <span className="text-sm font-black">{item.id}</span>
                                <span className="text-[9px] px-2 py-0.5 rounded bg-black/30 uppercase">{item.tip}</span>
                            </div>
                            <div className="text-[10px] text-slate-300 mt-1">{item.kupac_naziv} | Status: {item.status}</div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function OtpremniceModule({ user, header, setHeader, onExit }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const currentUser = user?.ime_prezime ? user : loggedUser;
    const hasKupacEdit = currentUser.uloga === 'admin' || currentUser.uloga === 'superadmin' || (currentUser.dozvole && currentUser.dozvole.includes('Baza Kupaca (Edit)'));
    const hasKatalogEdit = currentUser.uloga === 'admin' || currentUser.uloga === 'superadmin' || (currentUser.dozvole && currentUser.dozvole.includes('Katalog Proizvoda (Edit)'));

    const saas = useSaaS('otpremnice_zaglavlje', {
        boja_kartice: '#1e293b',
        boja_slova: '#ffffff',
        velicina_naslova: '16',
        boja_naslova: 'text-orange-500',
        polja: [
            { id: 'kupac', label: '* KUPAC (Primalac robe)', span: 'col-span-2' },
            { id: 'broj', label: 'BROJ OTPREMNICE', span: 'col-span-1' },
            { id: 'veza', label: 'Vezni RN / Ponuda', span: 'col-span-1' },
            { id: 'datum', label: 'Datum Otpreme', span: 'col-span-1' },
            { id: 'vozac', label: 'Ime Vozača / Prevoznik', span: 'col-span-1' },
            { id: 'registracija', label: 'Registarske Tablice', span: 'col-span-1' },
            { id: 'status', label: 'Status Otpremnice', span: 'col-span-1' }
        ]
    });

    const aktivnaPolja = saas.ui.polja?.length > 0 ? saas.ui.polja : saas.defaultConfig.polja;
    const dragItem = useRef(null);
    const dragOverItem = useRef(null);

    const handleDragStart = (e, index) => { dragItem.current = index; };
    const handleDragEnter = (e, index) => { dragOverItem.current = index; };
    const handleDrop = () => {
        if (dragItem.current === null || dragOverItem.current === null) return;
        const novaLista = [...aktivnaPolja];
        const premjesteni = novaLista[dragItem.current];
        novaLista.splice(dragItem.current, 1);
        novaLista.splice(dragOverItem.current, 0, premjesteni);
        dragItem.current = null;
        dragOverItem.current = null;
        saas.setUi({ ...saas.ui, polja: novaLista });
    };
    const updatePolje = (index, key, val) => {
        const novaLista = [...aktivnaPolja];
        novaLista[index][key] = val;
        saas.setUi({ ...saas.ui, polja: novaLista });
    };
    const toggleVelicinaPolja = (index) => {
        const novaLista = [...aktivnaPolja];
        const tr = novaLista[index].span;
        novaLista[index].span = tr === 'col-span-1' ? 'col-span-2' : (tr === 'col-span-2' ? 'col-span-4' : 'col-span-1');
        saas.setUi({ ...saas.ui, polja: novaLista });
    };
    const spremiDimenzije = (e, index) => {
        if (!saas.isEditMode) return;
        const w = e.currentTarget.style.width;
        const h = e.currentTarget.style.height;
        if (w || h) {
            const novaLista = [...aktivnaPolja];
            if (w) novaLista[index].customWidth = w;
            if (h) novaLista[index].customHeight = h;
            saas.setUi({ ...saas.ui, polja: novaLista });
        }
    };

    const [tab, setTab] = useState('nova');
    const [kupci, setKupci] = useState([]);
    const [katalog, setKatalog] = useState([]);
    const [nalozi, setNalozi] = useState([]);
    const [ponude, setPonude] = useState([]);
    const [otpremnice, setOtpremnice] = useState([]);
    const [slobodniPaketi, setSlobodniPaketi] = useState([]);
    const [loadingData, setLoadingData] = useState(false);

    const [showBrziKupac, setShowBrziKupac] = useState(false);
    const [showBrziKatalog, setShowBrziKatalog] = useState(false);
    const [isScanning, setIsScanning] = useState(false);
    const [scanTarget, setScanTarget] = useState('nalog'); // 'nalog' | 'paket'

    const [dialog, setDialog] = useState({ isOpen: false });
    const prikaziDialog = (opcije) => setDialog({ isOpen: true, confirmText: 'POTVRDI', cancelText: 'ZATVORI', ...opcije });
    const zatvoriDialog = () => setDialog({ isOpen: false });

    // Modal za odabir paketa sa lagera i djelimično skidanje (rasturanje paketa)
    const [showLagerModal, setShowLagerModal] = useState(false);
    const [pretragaLagera, setPretragaLagera] = useState('');
    const [odabraniPaketZaUtovar, setOdabraniPaketZaUtovar] = useState(null);
    const [modUtovaraPaketa, setModUtovaraPaketa] = useState('CIJELI'); // 'CIJELI' | 'DJELIMICNO'
    const [djelimicnaKolicina, setDjelimicnaKolicina] = useState('');
    const [djelimicnaJm, setDjelimicnaJm] = useState('kom');

    const generisiID = () => `OTP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const [form, setForm] = useState({
        id: generisiID(),
        broj_veze: '',
        kupac_naziv: '',
        datum: new Date().toISOString().split('T')[0],
        vozac: '',
        registracija: '',
        napomena: '',
        status: 'ISPORUČENO'
    });

    const [stavke, setStavke] = useState([]);
    const [potvrdeMapa, setPotvrdeMapa] = useState({});
    const [dokazModalInfo, setDokazModalInfo] = useState(null);
    const [isEditingOtpremnica, setIsEditingOtpremnica] = useState(false);
    const [skenerInput, setSkenerInput] = useState('');
    const [paketScanInput, setPaketScanInput] = useState('');

    const [stavkaForm, setStavkaForm] = useState({
        id: null,
        sifra_unos: '',
        kolicina_unos: '',
        jm_unos: 'kom',
        kolicina_obracun: '',
        jm_obracun: 'm3'
    });
    const [trenutniProizvod, setTrenutniProizvod] = useState(null);

    useEffect(() => {
        load();
    }, []);

    const load = async () => {
        setLoadingData(true);
        try {
            const [kRes, catRes, rnRes, ponRes, otpRes, pakRes, potRes] = await Promise.all([
                supabase.from('kupci').select('*').order('naziv'),
                supabase.from('katalog_proizvoda').select('*').order('sifra'),
                supabase.from('radni_nalozi').select('*').neq('status', 'OBRISANO').order('datum', { ascending: false }),
                supabase.from('ponude').select('*').neq('status', 'OBRISANO').order('datum', { ascending: false }),
                supabase.from('otpremnice').select('*').order('datum', { ascending: false }),
                supabase.from('paketi').select('*').not('closed_at', 'is', null).is('otpremnica_id', null).gt('kolicina_final', 0).order('created_at', { ascending: false }),
                supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', POTVRDE_MODUL_KEY).maybeSingle()
            ]);

            setKupci(kRes.data || []);
            setKatalog(catRes.data || []);
            setNalozi(rnRes.data || []);
            setPonude(ponRes.data || []);
            const sveOtp = otpRes.data || [];
            setOtpremnice(sveOtp);
            setPotvrdeMapa((potRes?.data?.postavke_jsonb && typeof potRes.data.postavke_jsonb === 'object') ? potRes.data.postavke_jsonb : {});

            // Grupiši slobodne pakete na lageru po paket_id
            const siroviPaketi = pakRes.data || [];
            const mapaPaketa = {};
            siroviPaketi.forEach(p => {
                const pid = p.paket_id;
                if (!pid) return;
                const deb = parseFloat(p.debljina || 0);
                const sir = parseFloat(p.sirina || 0);
                const duz = parseFloat(p.duzina || 0);
                const vol1Kom = (deb > 0 && sir > 0 && duz > 0) ? (deb / 100) * (sir / 100) * (duz / 100) : 0;
                const m3Red = parseFloat(p.kolicina_final || 0);
                let komRed = parseFloat(p.kolicina_ulaz ?? p.komada ?? 0);
                if ((p.jm || 'kom').toLowerCase() !== 'kom' && vol1Kom > 0) {
                    komRed = Math.round(m3Red / vol1Kom);
                }

                if (!mapaPaketa[pid]) {
                    mapaPaketa[pid] = {
                        ...p,
                        ukupno_m3: m3Red,
                        ukupno_kom: komRed,
                        redovi_baze: [p]
                    };
                } else {
                    mapaPaketa[pid].ukupno_m3 += m3Red;
                    mapaPaketa[pid].ukupno_kom += komRed;
                    mapaPaketa[pid].redovi_baze.push(p);
                }
            });
            setSlobodniPaketi(Object.values(mapaPaketa));

        } catch (err) {
            console.error("Greška pri učitavanju otpremnica:", err);
        } finally {
            setLoadingData(false);
        }
    };

    const zapisiU_Log = async (akcija, detalji, nivo = 'INFO') => {
        await supabase.from('sistem_audit_log').insert([{
            korisnik: currentUser.ime_prezime || 'Sistem',
            akcija,
            detalji,
            nivo_alarma: nivo,
            pregledano: false,
            vrijeme: new Date().toISOString()
        }]);
    };

    const handleVezaInput = (val, isEnter = false) => {
        setSkenerInput(val);
        if (isEnter && val) ucitajVezniDokument(val);
    };

    const ucitajVezniDokument = async (broj) => {
        const cist = (broj || '').toUpperCase().trim();
        if (!cist) return;

        let dok = nalozi.find(n => n.id === cist) || ponude.find(p => p.id === cist);
        if (!dok) {
            if (cist.startsWith('RN-')) {
                const { data } = await supabase.from('radni_nalozi').select('*').ilike('id', cist).maybeSingle();
                dok = data;
            } else if (cist.startsWith('PON-')) {
                const { data } = await supabase.from('ponude').select('*').ilike('id', cist).maybeSingle();
                dok = data;
            }
        }

        if (!dok) {
            return prikaziDialog({ tip: 'greska', naslov: 'Nije pronađeno', poruka: `Dokument ${cist} nije pronađen u bazi!`, onCancel: zatvoriDialog });
        }

        const stavkeDok = (dok.stavke_jsonb || []).map(s => ({
            id: Math.random().toString(),
            sifra: s.sifra,
            naziv: s.naziv,
            dimenzije: s.dimenzije || '',
            kolicina_unos: parseFloat(s.kolicina_unos || s.kolicina_obracun || 0),
            jm_unos: s.jm_unos || 'kom',
            kolicina_obracun: parseFloat(s.kolicina_obracun || 0),
            jm_obracun: s.jm_obracun || 'm3'
        }));

        setForm(prev => ({
            ...prev,
            broj_veze: dok.id,
            kupac_naziv: dok.kupac_naziv || prev.kupac_naziv,
            napomena: dok.napomena || prev.napomena
        }));
        setStavke(stavkeDok);
        setSkenerInput('');
        toast.success(`Učitani podaci iz dokumenta ${dok.id}!`);
    };

    // 🟢 OTVARANJE PAKETA SA LAGERA (CIJELI ILI DJELIMIČNO RASTURANJE)
    const klikniNaPaketSaLagera = (paket) => {
        setOdabraniPaketZaUtovar(paket);
        setModUtovaraPaketa('CIJELI');
        setDjelimicnaKolicina('');
        setDjelimicnaJm(paket.jm || 'kom');
    };

    const izracunajDjelimicniM3 = useMemo(() => {
        if (!odabraniPaketZaUtovar || !djelimicnaKolicina) return 0;
        const kol = parseFloat(djelimicnaKolicina);
        if (isNaN(kol) || kol <= 0) return 0;
        const pr = preracunajKolicinu(
            kol,
            djelimicnaJm,
            'm3',
            odabraniPaketZaUtovar.debljina,
            odabraniPaketZaUtovar.sirina,
            odabraniPaketZaUtovar.duzina
        );
        return pr.m3 > 0 ? pr.m3 : kol;
    }, [odabraniPaketZaUtovar, djelimicnaKolicina, djelimicnaJm]);

    const potvrdiUtovarPaketa = () => {
        if (!odabraniPaketZaUtovar) return;
        const p = odabraniPaketZaUtovar;
        const dimStr = `${p.debljina}x${p.sirina}x${p.duzina}`;

        if (modUtovaraPaketa === 'CIJELI') {
            const novaStavka = {
                id: Math.random().toString(),
                paket_id: p.paket_id,
                tip_utovara: 'CIJELI',
                lager_umanjen: false,
                sifra: p.sifra_proizvoda || p.paket_id,
                naziv: `${p.naziv_proizvoda} [Paket: ${p.paket_id}]`,
                dimenzije: dimStr,
                debljina: p.debljina,
                sirina: p.sirina,
                duzina: p.duzina,
                kolicina_unos: p.ukupno_kom || p.kolicina_ulaz || 1,
                jm_unos: p.jm || 'kom',
                kolicina_obracun: parseFloat(p.ukupno_m3.toFixed(4)),
                jm_obracun: 'm3'
            };
            setStavke(prev => [...prev, novaStavka]);
            setOdabraniPaketZaUtovar(null);
            setShowLagerModal(false);
            toast.success(`Cijeli paket ${p.paket_id} (${p.ukupno_m3.toFixed(3)} m³) dodan na otpremnicu!`);
        } else {
            const kol = parseFloat(djelimicnaKolicina);
            const m3ZaSkinuti = izracunajDjelimicniM3;

            if (isNaN(kol) || kol <= 0 || m3ZaSkinuti <= 0) {
                return toast.error("Unesite ispravnu količinu veću od 0 za djelimično preuzimanje!");
            }
            if (m3ZaSkinuti > p.ukupno_m3 + 0.001) {
                return toast.error(`Ne možete skinuti ${m3ZaSkinuti.toFixed(3)} m³ jer paket ima ukupno ${p.ukupno_m3.toFixed(3)} m³!`);
            }

            const jeZapravoCijeli = Math.abs(m3ZaSkinuti - p.ukupno_m3) < 0.0005;

            const novaStavka = {
                id: Math.random().toString(),
                paket_id: p.paket_id,
                tip_utovara: jeZapravoCijeli ? 'CIJELI' : 'DJELIMICNO',
                lager_umanjen: false,
                sifra: p.sifra_proizvoda || p.paket_id,
                naziv: `${p.naziv_proizvoda} [Dio paketa: ${p.paket_id}]`,
                dimenzije: dimStr,
                debljina: p.debljina,
                sirina: p.sirina,
                duzina: p.duzina,
                kolicina_unos: kol,
                jm_unos: djelimicnaJm,
                kolicina_obracun: parseFloat(m3ZaSkinuti.toFixed(4)),
                jm_obracun: 'm3'
            };

            setStavke(prev => [...prev, novaStavka]);
            setOdabraniPaketZaUtovar(null);
            setShowLagerModal(false);
            toast.success(`Dodano ${kol} ${djelimicnaJm} (${m3ZaSkinuti.toFixed(3)} m³) iz paketa ${p.paket_id}!`);
        }
    };

    const skenirajPaketDirektno = async (kod) => {
        const pid = (kod || '').toUpperCase().trim();
        if (!pid) return;
        const nadjeni = slobodniPaketi.find(p => p.paket_id.toUpperCase() === pid);
        if (nadjeni) {
            klikniNaPaketSaLagera(nadjeni);
            setShowLagerModal(true);
            setPaketScanInput('');
        } else {
            prikaziDialog({ tip: 'greska', naslov: 'Paket nije na stanju', poruka: `Paket "${pid}" nije pronađen među slobodnim zaključanim paketima na lageru!`, onCancel: zatvoriDialog });
            setPaketScanInput('');
        }
    };

    const handleProizvodSelect = (nadjeni) => {
        setTrenutniProizvod(nadjeni || null);
        if (nadjeni) {
            setStavkaForm({
                id: null,
                sifra_unos: `${nadjeni.sifra} | ${nadjeni.naziv}`,
                kolicina_unos: '',
                jm_unos: 'kom',
                kolicina_obracun: '',
                jm_obracun: nadjeni.default_jedinica || 'm3'
            });
        }
    };

    useEffect(() => {
        if (!trenutniProizvod || !stavkaForm.kolicina_unos) return;
        const pr = preracunajKolicinu(
            stavkaForm.kolicina_unos,
            stavkaForm.jm_unos,
            stavkaForm.jm_obracun,
            trenutniProizvod.visina,
            trenutniProizvod.sirina,
            trenutniProizvod.duzina
        );
        setStavkaForm(prev => ({
            ...prev,
            kolicina_obracun: pr.ciljnaKolicina > 0 ? pr.ciljnaKolicina.toFixed(4) : stavkaForm.kolicina_unos
        }));
    }, [stavkaForm.kolicina_unos, stavkaForm.jm_unos, stavkaForm.jm_obracun, trenutniProizvod]);

    const dodajRucnuStavku = () => {
        if (!trenutniProizvod || !stavkaForm.kolicina_obracun || parseFloat(stavkaForm.kolicina_obracun) <= 0 || parseFloat(stavkaForm.kolicina_unos) <= 0) {
            return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravna Količina', poruka: "Odaberite proizvod i unesite pozitivnu količinu veću od 0!", onCancel: zatvoriDialog });
        }

        const postojecaStavka = stavkaForm.id ? stavke.find(s => s.id === stavkaForm.id) : null;
        const pidIzPostojece = postojecaStavka ? izvuciPaketIdIzStavke(postojecaStavka) : null;

        const nova = {
            ...(postojecaStavka || {}),
            id: stavkaForm.id || Math.random().toString(),
            paket_id: pidIzPostojece || undefined,
            tip_utovara: postojecaStavka?.tip_utovara || (pidIzPostojece ? 'DJELIMICNO' : undefined),
            lager_umanjen: false,
            sifra: trenutniProizvod.sifra,
            naziv: pidIzPostojece && !(trenutniProizvod.naziv || '').includes(pidIzPostojece)
                ? `${trenutniProizvod.naziv} [Dio paketa: ${pidIzPostojece}]`
                : trenutniProizvod.naziv,
            dimenzije: `${trenutniProizvod.visina}x${trenutniProizvod.sirina}x${trenutniProizvod.duzina}`,
            debljina: trenutniProizvod.visina,
            sirina: trenutniProizvod.sirina,
            duzina: trenutniProizvod.duzina,
            kolicina_unos: parseFloat(stavkaForm.kolicina_unos),
            jm_unos: stavkaForm.jm_unos,
            kolicina_obracun: parseFloat(stavkaForm.kolicina_obracun),
            jm_obracun: stavkaForm.jm_obracun
        };

        if (stavkaForm.id) {
            setStavke(stavke.map(s => s.id === stavkaForm.id ? nova : s));
        } else {
            setStavke([...stavke, nova]);
        }

        setStavkaForm({ id: null, sifra_unos: '', kolicina_unos: '', jm_unos: 'kom', kolicina_obracun: '', jm_obracun: 'm3' });
        setTrenutniProizvod(null);
    };

    const urediStavku = (s) => {
        const kat = katalog.find(k => k.sifra === s.sifra) || {
            sifra: s.sifra || s.paket_id || 'PAKET',
            naziv: s.naziv || 'Stavka sa lagera',
            visina: s.debljina || 0,
            sirina: s.sirina || 0,
            duzina: s.duzina || 0,
            default_jedinica: s.jm_obracun || 'm3'
        };
        setTrenutniProizvod(kat);
        setStavkaForm({
            id: s.id,
            sifra_unos: kat.sifra ? `${kat.sifra} | ${kat.naziv}` : s.naziv,
            kolicina_unos: s.kolicina_unos,
            jm_unos: s.jm_unos || 'kom',
            kolicina_obracun: s.kolicina_obracun,
            jm_obracun: s.jm_obracun || 'm3'
        });
    };

    const ukloniStavku = (id) => {
        setStavke(stavke.filter(s => s.id !== id));
        if (stavkaForm.id === id) {
            setStavkaForm({ id: null, sifra_unos: '', kolicina_unos: '', jm_unos: 'kom', kolicina_obracun: '', jm_obracun: 'm3' });
            setTrenutniProizvod(null);
        }
    };

    // Pomoćna funkcija koja nepogrešivo izvlači paket_id iz stavke (bilo iz st.paket_id ili iz teksta "[Paket: ...]" / "[Dio paketa: ...]")
    const izvuciPaketIdIzStavke = (st) => {
        if (st.paket_id) return String(st.paket_id).trim();
        const m = String(st.naziv || '').match(/\[(?:Dio paketa|Paket):\s*([^\]]+)\]/i);
        if (m && m[1]) return m[1].trim();
        if (st.sifra && slobodniPaketi.some(sp => sp.paket_id === st.sifra)) return String(st.sifra).trim();
        return null;
    };

    // 🟢 1. FIFO SKIDANJE SA LAGERA (PODRŽAVA I VIŠEREDNE PAKETE I DECIMALNE KOMADE!)
    const izvrsiSkidanjeSaLageraZaStavke = async (otpId, listaStavki) => {
        const azuriraneStavke = [];

        for (let st of listaStavki) {
            const pid = izvuciPaketIdIzStavke(st);

            if (!pid || st.lager_umanjen === true) {
                azuriraneStavke.push(pid ? { ...st, paket_id: pid } : st);
                continue;
            }

            const { data: redoviPaketa } = await supabase
                .from('paketi')
                .select('*')
                .eq('paket_id', pid)
                .is('otpremnica_id', null)
                .gt('kolicina_final', 0)
                .order('created_at', { ascending: true });

            if (!redoviPaketa || redoviPaketa.length === 0) {
                azuriraneStavke.push({ ...st, paket_id: pid, lager_umanjen: true });
                continue;
            }

            const ukupnoUBaziM3 = redoviPaketa.reduce((s, r) => s + parseFloat(r.kolicina_final || 0), 0);
            const uzetoM3 = parseFloat(st.kolicina_obracun || 0);
            const jeCijeli = st.tip_utovara === 'CIJELI' || Math.abs(uzetoM3 - ukupnoUBaziM3) < 0.0005 || uzetoM3 >= ukupnoUBaziM3;

            if (jeCijeli) {
                const redIds = redoviPaketa.map(r => r.id);
                await supabase.from('paketi').update({ otpremnica_id: otpId, status: 'ISPORUČENO' }).in('id', redIds);
                await supabase.from('sistem_audit_log').insert([{
                    korisnik: currentUser.ime_prezime || 'Otprema',
                    akcija: 'OTPREMA_CIJELOG_PAKETA',
                    detalji: `Paket ${pid}: Cijeli paket (${ukupnoUBaziM3.toFixed(3)} m³) isporučen na otpremnici ${otpId} (${form.kupac_naziv}).`,
                    nivo_alarma: 'INFO',
                    pregledano: true,
                }]);
                azuriraneStavke.push({
                    ...st,
                    paket_id: pid,
                    tip_utovara: 'CIJELI',
                    lager_umanjen: true,
                    lager_skidanja: redoviPaketa.map(r => ({ row_id: r.id, tip: 'CIJELI', m3: parseFloat(r.kolicina_final || 0), kom: parseFloat(r.kolicina_ulaz ?? r.komada ?? 0), jm: r.jm || 'kom' }))
                });
            } else {
                // FIFO skidanje red po red — nikad ne stvara fantomsku kubikažu na višerednim paketima!
                let preostaloZaSkinutiM3 = uzetoM3;
                const skidanja = [];

                for (const red of redoviPaketa) {
                    if (preostaloZaSkinutiM3 <= 0.0001) break;
                    const redM3 = parseFloat(red.kolicina_final || 0);
                    if (redM3 <= 0) continue;

                    const deb = parseFloat(red.debljina || st.debljina || 0);
                    const sir = parseFloat(red.sirina || st.sirina || 0);
                    const duz = parseFloat(red.duzina || st.duzina || 0);
                    const vol1Kom = (deb > 0 && sir > 0 && duz > 0) ? (deb / 100) * (sir / 100) * (duz / 100) : 0;

                    if (preostaloZaSkinutiM3 >= redM3 - 0.0004) {
                        await supabase.from('paketi').update({
                            otpremnica_id: otpId,
                            status: 'ISPORUČENO',
                            last_modified_by: currentUser.ime_prezime || 'Otprema',
                            last_modified_at: new Date().toISOString()
                        }).eq('id', red.id);
                        skidanja.push({ row_id: red.id, tip: 'CIJELI_RED', m3: redM3, kom: parseFloat(red.kolicina_ulaz ?? red.komada ?? 0), jm: red.jm || 'kom' });
                        preostaloZaSkinutiM3 = Math.max(0, preostaloZaSkinutiM3 - redM3);
                    } else {
                        const skiniM3 = preostaloZaSkinutiM3;
                        const noviM3 = parseFloat(Math.max(0.0001, redM3 - skiniM3).toFixed(4));
                        const stariJm = String(red.jm || 'kom').toLowerCase();
                        let stariKom = stariJm === 'kom'
                            ? parseFloat(red.kolicina_ulaz ?? red.komada ?? 0)
                            : (vol1Kom > 0 ? parseFloat((redM3 / vol1Kom).toFixed(2)) : parseFloat(red.kolicina_ulaz ?? 0));
                        if (stariKom <= 0 && vol1Kom > 0) stariKom = parseFloat((redM3 / vol1Kom).toFixed(2));

                        let uzetoKom = (String(st.jm_unos || 'kom').toLowerCase() === 'kom' && Math.abs(skiniM3 - uzetoM3) < 0.0005)
                            ? parseFloat(st.kolicina_unos || 0)
                            : (vol1Kom > 0 ? parseFloat((skiniM3 / vol1Kom).toFixed(2)) : 0);
                        const noviKom = Math.max(0.01, parseFloat((stariKom - uzetoKom).toFixed(2)));

                        await supabase.from('paketi').update({
                            kolicina_final: noviM3,
                            kubikaza: noviM3,
                            kolicina_m3: noviM3,
                            kolicina_ulaz: noviKom,
                            komada: noviKom,
                            jm: 'kom',
                            last_modified_by: currentUser.ime_prezime || 'Otprema',
                            last_modified_at: new Date().toISOString()
                        }).eq('id', red.id);

                        skidanja.push({ row_id: red.id, tip: 'DJELIMICNO', m3: parseFloat(skiniM3.toFixed(4)), kom: parseFloat(uzetoKom.toFixed(2)), jm: 'kom' });
                        preostaloZaSkinutiM3 = 0;
                    }
                }

                const novoUkupnoM3 = Math.max(0, ukupnoUBaziM3 - uzetoM3);
                await supabase.from('sistem_audit_log').insert([{
                    korisnik: currentUser.ime_prezime || 'Otprema',
                    akcija: 'DJELIMIČNA_OTPREMA_PAKETA',
                    detalji: `Paket ${pid}: Djelimična otprema na otpremnici ${otpId} (${form.kupac_naziv}). Isporučeno: ${st.kolicina_unos} ${st.jm_unos || 'kom'} (${uzetoM3.toFixed(3)} m³). Preostalo na paketu: ${novoUkupnoM3.toFixed(3)} m³.`,
                    nivo_alarma: 'INFO',
                    pregledano: true,
                }]);

                azuriraneStavke.push({ ...st, paket_id: pid, tip_utovara: 'DJELIMICNO', lager_umanjen: true, lager_skidanja: skidanja });
            }
        }

        return azuriraneStavke;
    };

    // 🟢 2. TAČAN POVRAT ZALIHE NA LAGER (KORISTI SNAPSHOT SKIDANJA ZA VIŠEREDNE PAKETE!)
    const vratiSkidanjeSaLageraZaStavke = async (otpId, listaStavki, prethodniStatusOtpremnice) => {
        const azuriraneStavke = [];

        for (let st of listaStavki) {
            const pid = izvuciPaketIdIzStavke(st);
            const trebaVratiti = Boolean(pid && (st.lager_umanjen === true || prethodniStatusOtpremnice === 'ISPORUČENO'));

            if (!trebaVratiti) {
                azuriraneStavke.push({ ...st, lager_umanjen: false, lager_skidanja: undefined });
                continue;
            }

            const uzetoM3 = parseFloat(st.kolicina_obracun || 0);

            if (Array.isArray(st.lager_skidanja) && st.lager_skidanja.length > 0) {
                for (const sk of st.lager_skidanja) {
                    if (sk.tip === 'CIJELI' || sk.tip === 'CIJELI_RED') {
                        await supabase.from('paketi').update({ otpremnica_id: null, status: 'NA STANJU' }).eq('id', sk.row_id);
                    } else {
                        const { data: red } = await supabase.from('paketi').select('*').eq('id', sk.row_id).maybeSingle();
                        if (red) {
                            const vraceniM3 = parseFloat((parseFloat(red.kolicina_final || 0) + parseFloat(sk.m3 || 0)).toFixed(4));
                            const vraceniKom = parseFloat((parseFloat(red.kolicina_ulaz ?? red.komada ?? 0) + parseFloat(sk.kom || 0)).toFixed(2));
                            await supabase.from('paketi').update({
                                otpremnica_id: null,
                                status: 'NA STANJU',
                                kolicina_final: vraceniM3,
                                kubikaza: vraceniM3,
                                kolicina_m3: vraceniM3,
                                kolicina_ulaz: vraceniKom,
                                komada: vraceniKom,
                                jm: 'kom',
                                last_modified_by: currentUser.ime_prezime || 'Otprema',
                                last_modified_at: new Date().toISOString()
                            }).eq('id', red.id);
                        }
                    }
                }
                await zapisiU_Log(
                    'ALARM_POVRAT_OTPREMNICE_U_PRIPREMU',
                    `🚨 Paket ${pid}: Otpremnica ${otpId} (${form.kupac_naziv}) vraćena/izmijenjena — vraćeno ${uzetoM3.toFixed(3)} m³ na stanje lagera.`,
                    'CRVENO'
                );
            } else if (st.tip_utovara === 'CIJELI') {
                await supabase.from('paketi').update({ otpremnica_id: null, status: 'NA STANJU' }).eq('paket_id', pid).eq('otpremnica_id', otpId);
                await zapisiU_Log(
                    'ALARM_POVRAT_OTPREMNICE_U_PRIPREMU',
                    `🚨 Paket ${pid}: Otpremnica ${otpId} (${form.kupac_naziv}) vraćena iz ISPORUČENO u KREIRANA! Cijeli paket (${uzetoM3.toFixed(3)} m³) vraćen na stanje lagera.`,
                    'CRVENO'
                );
            } else {
                const { data: redoviPaketa } = await supabase.from('paketi').select('*').eq('paket_id', pid).order('created_at', { ascending: true });
                if (redoviPaketa && redoviPaketa.length > 0) {
                    const prviRed = redoviPaketa[0];
                    const deb = parseFloat(prviRed.debljina || st.debljina || 0);
                    const sir = parseFloat(prviRed.sirina || st.sirina || 0);
                    const duz = parseFloat(prviRed.duzina || st.duzina || 0);
                    const vol1Kom = (deb > 0 && sir > 0 && duz > 0) ? (deb / 100) * (sir / 100) * (duz / 100) : 0;

                    const trenutniM3 = parseFloat(prviRed.kolicina_final || 0);
                    const vraceniM3 = parseFloat((trenutniM3 + uzetoM3).toFixed(4));
                    const stariJm = String(prviRed.jm || 'kom').toLowerCase();
                    let trenutniKom = stariJm === 'kom'
                        ? parseFloat(prviRed.kolicina_ulaz ?? prviRed.komada ?? 0)
                        : (vol1Kom > 0 ? parseFloat((trenutniM3 / vol1Kom).toFixed(2)) : 0);

                    let uzetoKom = String(st.jm_unos || 'kom').toLowerCase() === 'kom'
                        ? parseFloat(st.kolicina_unos || 0)
                        : (vol1Kom > 0 ? parseFloat((uzetoM3 / vol1Kom).toFixed(2)) : 0);
                    const vraceniKom = parseFloat((trenutniKom + uzetoKom).toFixed(2));
                    await supabase.from('paketi').update({
                        otpremnica_id: null,
                        status: 'NA STANJU',
                        kolicina_final: vraceniM3,
                        kubikaza: vraceniM3,
                        kolicina_m3: vraceniM3,
                        kolicina_ulaz: vraceniKom,
                        komada: vraceniKom,
                        jm: 'kom',
                        last_modified_by: currentUser.ime_prezime || 'Otprema',
                        last_modified_at: new Date().toISOString()
                    }).eq('id', prviRed.id);

                    await zapisiU_Log(
                        'ALARM_POVRAT_DJELIMIČNE_OTPREME',
                        `🚨 Paket ${pid}: Otpremnica ${otpId} (${form.kupac_naziv}) vraćena iz ISPORUČENO u KREIRANA! Vraćeno ${uzetoKom} kom (${uzetoM3.toFixed(3)} m³) na lager.`,
                        'CRVENO'
                    );
                }
            }

            azuriraneStavke.push({ ...st, paket_id: pid, lager_umanjen: false, lager_skidanja: undefined });
        }

        return azuriraneStavke;
    };

    const snimiOtpremnicu = async () => {
        if (!form.kupac_naziv) return prikaziDialog({ tip: 'upozorenje', naslov: 'Kupac Obavezan', poruka: "Morate odabrati kupca!", onCancel: zatvoriDialog });
        if (stavke.length === 0) return prikaziDialog({ tip: 'upozorenje', naslov: 'Nema Stavki', poruka: "Otpremnica mora imati stavke!", onCancel: zatvoriDialog });

        // 💳 Provjera kreditnog limita i zakašnjenja kod isporuke (samo Superadmin ili ovlaštena osoba može zaobići blokadu)
        if (form.status === 'ISPORUČENO') {
            try {
                const svjezaKartica = await izracunajKarticuKupca(form.kupac_naziv);
                if (svjezaKartica?.zahtijevaBlokadu) {
                    const imaOvlastenje = mozeUredjivatiKreditniLimit(currentUser);
                    const razlog = [
                        svjezaKartica.prekoracenLimit ? `Otvoreni dug (${svjezaKartica.otvoreniDugKM.toFixed(2)} KM) prelazi kreditni limit (${svjezaKartica.limitPostavka.limitKM.toFixed(2)} KM).` : '',
                        svjezaKartica.kasniPrekoLimita ? `Kupac ima neplaćene račune starije od ${svjezaKartica.limitPostavka.maxKasnjenjeDana} dana (max kašnjenje: ${svjezaKartica.maxKasnjenjeKupca} dana).` : '',
                    ].filter(Boolean).join('\n');

                    if (!imaOvlastenje) {
                        return prikaziDialog({
                            tip: 'greska',
                            naslov: '🔒 BLOKADA OTPREME (Kreditni Limit)',
                            poruka: `Isporuka kupcu "${form.kupac_naziv}" je blokirana!\n\n${razlog}\n\nOdobrenje može izvršiti isključivo Superadmin ili osoba sa ovlaštenjem "${DOZVOLA_KREDITNI_LIMIT}".`,
                            onCancel: zatvoriDialog
                        });
                    } else {
                        toast.warning(`⚠️ Kreditna blokada zaobiđena vašim ovlaštenjem (${form.kupac_naziv}).`);
                    }
                }
            } catch (e) {}
        }

        const otpId = form.id.toUpperCase().trim();
        let konacneStavke = stavke.map(s => ({ ...s }));

        // Uvijek čitaj svježe prethodno stanje iz baze da spriječiš duplo skidanje kod izmjene ili brisanja stavki!
        let prethodniStatus = null;
        let prethodneStavke = [];
        if (isEditingOtpremnica) {
            const { data: dbOtp } = await supabase.from('otpremnice').select('status, stavke_jsonb').eq('id', otpId).maybeSingle();
            const postojeca = dbOtp || otpremnice.find(o => o.id === otpId);
            prethodniStatus = postojeca?.status || null;
            prethodneStavke = Array.isArray(postojeca?.stavke_jsonb) ? postojeca.stavke_jsonb : [];
        }

        // Ako je prethodno bila ISPORUČENO (ili imala skinute stavke), prvo precizno vrati prethodno skinute količine
        if (isEditingOtpremnica && (prethodniStatus === 'ISPORUČENO' || prethodneStavke.some(s => s.lager_umanjen))) {
            await vratiSkidanjeSaLageraZaStavke(otpId, prethodneStavke, prethodniStatus);
            konacneStavke = konacneStavke.map(s => ({ ...s, lager_umanjen: false, lager_skidanja: undefined }));
        }

        if (form.status === 'ISPORUČENO') {
            konacneStavke = await izvrsiSkidanjeSaLageraZaStavke(otpId, konacneStavke);
        } else {
            konacneStavke = konacneStavke.map(s => ({ ...s, lager_umanjen: false, lager_skidanja: undefined }));
        }

        const payload = {
            id: otpId,
            broj_veze: form.broj_veze || null,
            kupac_naziv: form.kupac_naziv,
            datum: form.datum || new Date().toISOString().split('T')[0],
            vozac: form.vozac || '',
            registracija: form.registracija || '',
            napomena: form.napomena || '',
            stavke_jsonb: konacneStavke,
            status: form.status,
            snimio_korisnik: currentUser.ime_prezime || 'Sistem'
        };

        let res;
        if (isEditingOtpremnica) {
            res = await supabase.from('otpremnice').update(payload).eq('id', otpId);
        } else {
            res = await supabase.from('otpremnice').insert([payload]);
        }

        if (res.error) {
            return prikaziDialog({ tip: 'greska', naslov: 'Greška pri snimanju', poruka: formatDbError(res.error, 'Otpremnica'), onCancel: zatvoriDialog });
        }

        await zapisiU_Log(isEditingOtpremnica ? 'IZMJENA_OTPREMNICE' : 'KREIRANA_OTPREMNICA', `Otpremnica ${otpId} (${form.kupac_naziv}) - Status: ${form.status}`);

        await load();
        resetFormu();
        setTab('lista');

        prikaziDialog({
            tip: 'uspjeh',
            naslov: isEditingOtpremnica ? 'Otpremnica Ažurirana!' : 'Otpremnica Kreirana!',
            poruka: `Otpremnica ${otpId} je uspješno sačuvana${form.status === 'ISPORUČENO' ? ' i stanje lagera je ažurirano' : ''}. Želite li isprintati otpremnicu?`,
            confirmText: '🖨️ DA, ŠTAMPAJ',
            cancelText: '✕ ZATVORI',
            onConfirm: () => { kreirajPDFPrivremeni(payload); zatvoriDialog(); },
            onCancel: zatvoriDialog
        });
    };

    const pokreniIzmjenuOtpremnice = (o) => {
        setForm({
            id: o.id,
            broj_veze: o.broj_veze || '',
            kupac_naziv: o.kupac_naziv || '',
            datum: o.datum || new Date().toISOString().split('T')[0],
            vozac: o.vozac || '',
            registracija: o.registracija || '',
            napomena: o.napomena || '',
            status: o.status || 'ISPORUČENO'
        });
        setStavke(o.stavke_jsonb || []);
        setIsEditingOtpremnica(true);
        setTab('nova');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const resetFormu = () => {
        setForm({
            id: generisiID(),
            broj_veze: '',
            kupac_naziv: '',
            datum: new Date().toISOString().split('T')[0],
            vozac: '',
            registracija: '',
            napomena: '',
            status: 'ISPORUČENO'
        });
        setStavke([]);
        setIsEditingOtpremnica(false);
        setSkenerInput('');
    };

    const formatirajDatum = (isoString) => {
        if (!isoString) return '';
        const [y, m, d] = isoString.split('T')[0].split('-');
        return `${d}.${m}.${y}.`;
    };

    // 🟢 DIREKTNA INTERNA POTVRDA U ERP-u ("Isporučeno i prihvaćeno") — dostupna Superadminu i svim osobama koje Superadmin ovlasti u Podešavanjima!
    const imaDozvoluPotvrdeOtpremnice = mozePotvrditiOtpremnicuInterno(currentUser);

    const potvrdiOtpremnicuInterno = async (o, e) => {
        if (e) e.stopPropagation();
        if (!imaDozvoluPotvrdeOtpremnice) {
            return prikaziDialog({
                tip: 'greska',
                naslov: '🔒 Nedostaje Ovlaštenje',
                poruka: `Potvrdu da je otpremnica isporučena i prihvaćena mogu izvršiti samo osobe koje je Superadmin ovlastio u Podešavanjima ("${DOZVOLA_POTVRDA_OTPREMNICE}").`,
                onCancel: zatvoriDialog,
            });
        }
        try {
            let konacneStavke = Array.isArray(o.stavke_jsonb) ? o.stavke_jsonb.map(s => ({ ...s })) : [];
            if (o.status !== 'ISPORUČENO') {
                konacneStavke = await izvrsiSkidanjeSaLageraZaStavke(o.id, konacneStavke);
                const { error: upErr } = await supabase
                    .from('otpremnice')
                    .update({ status: 'ISPORUČENO', stavke_jsonb: konacneStavke })
                    .eq('id', o.id);
                if (upErr) {
                    return toast.error(formatDbError(upErr, 'Otpremnica'));
                }
            }

            const res = await fetch('/api/potvrda', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tip: 'otpremnica',
                    id: o.id,
                    nacin: 'INTERNA_POTVRDA_ERP',
                    potvrdioIme: currentUser.ime_prezime || 'Ovlašteni korisnik',
                    korisnikUsername: currentUser.username || '',
                    napomena: 'Potvrđeno u ERP-u od strane ovlaštene osobe: Roba isporučena i prihvaćena',
                }),
            }).then((r) => r.json());

            if (res?.ok) {
                toast.success(`✅ Otpremnica ${o.id} je potvrđena kao ISPORUČENA I PRIHVAĆENA!`);
                await load();
            } else {
                toast.error(res?.error || 'Greška pri potvrdi otpremnice.');
            }
        } catch (err) {
            toast.error('Greška pri internoj potvrdi otpremnice.');
        }
    };

    const otvoriDokazIliLinkOtpremnice = (o, e) => {
        if (e) e.stopPropagation();
        const kljuc = kljucPotvrdeDokumenta('otpremnica', o.id);
        setDokazModalInfo({
            naslovDokumenta: `OTPREMNICA ${o.id} — ${o.kupac_naziv || ''}`,
            potvrda: potvrdeMapa[kljuc] || null,
            linkUrl: izgradiUrlDigitalnePotvrde('otpremnica', o.id),
        });
    };

    const podijeliOtpremnicuKupcu = (o, kanal, e) => {
        if (e) e.stopPropagation();
        const kObj = kupci.find((k) => k.naziv === o.kupac_naziv);
        const ukM3 = (o.stavke_jsonb || []).reduce((s, x) => s + izracunajStavkuM3(x), 0);
        const podaciShare = {
            tip: 'OTPREMNICA',
            broj: o.id,
            datum: formatirajDatum(o.datum),
            kupac: o.kupac_naziv,
            stavke: o.stavke_jsonb || [],
            ukupnoTekst: `${ukM3.toFixed(3)} m³`,
            napomena: o.napomena || '',
        };
        if (kanal === 'whatsapp') {
            posaljiDokumentWhatsApp(podaciShare, kObj?.rabati_jsonb?.kontakt?.telefon || '');
        } else {
            posaljiDokumentEmail(podaciShare, kObj?.rabati_jsonb?.kontakt?.email || '');
        }
    };

    const kreirajPDF = () => kreirajPDFPrivremeni({ ...form, stavke_jsonb: stavke });

    const izracunajStavkuM3 = (x) => {
        const kol = parseFloat(x?.kolicina_obracun ?? x?.kolicina ?? 0) || 0;
        const jm = String(x?.jm_obracun || x?.jm || 'm3').toLowerCase().trim();
        if (jm === 'm3' || jm === 'm³') return kol;
        let v = parseFloat(x?.debljina || 0);
        let s = parseFloat(x?.sirina || 0);
        let d = parseFloat(x?.duzina || 0);
        if ((v <= 0 || s <= 0 || d <= 0) && x?.dimenzije) {
            const m = String(x.dimenzije).match(/(\d+(?:\.\d+)?)\s*[xX*]\s*(\d+(?:\.\d+)?)\s*[xX*]\s*(\d+(?:\.\d+)?)/);
            if (m) { v = parseFloat(m[1]); s = parseFloat(m[2]); d = parseFloat(m[3]); }
        }
        if ((v <= 0 || s <= 0 || d <= 0) && x?.sifra) {
            const kat = katalog.find(k => k.sifra === x.sifra);
            if (kat) { v = parseFloat(kat.visina || 0); s = parseFloat(kat.sirina || 0); d = parseFloat(kat.duzina || 0); }
        }
        if (v > 0 && s > 0 && d > 0) {
            const pr = preracunajKolicinu(kol, jm, 'm3', v, s, d);
            if (pr.m3 > 0) return pr.m3;
        }
        return 0;
    };

    const kreirajPDFPrivremeni = async (podaci) => {
        const fscPostavke = await ucitajFscPostavke();
        const fscBannerHtml = generisiFscPdfHtml(fscPostavke);
        const stariNaslov = document.title;
        document.title = `otpremnica_${podaci.id}_${(podaci.kupac_naziv || 'Kupac').replace(/\s+/g, '_')}`;
        const listaStavki = podaci.stavke_jsonb || [];
        const ukupnoM3 = listaStavki.reduce((s, x) => s + izracunajStavkuM3(x), 0);
        const tezinaPdf = izracunajTezinuTereta(ukupnoM3, vrstaDrvetaTezina, vlagaTezina);

        const redovi = listaStavki.map((s, i) => {
            const kolUnosPrikaz = s.kolicina_unos ?? s.kolicina_obracun ?? s.kolicina ?? 0;
            const jmUnosPrikaz = s.jm_unos || s.jm_obracun || s.jm || 'm3';
            return `
            <tr>
                <td style="text-align:center; font-weight:bold;">${i + 1}.</td>
                <td><b>${s.sifra || '-'}</b> - ${s.naziv} ${s.dimenzije ? `<br/><span style="font-size:10px; color:#64748b;">Dimenzije: ${s.dimenzije} cm</span>` : ''}</td>
                <td style="text-align:center;">${kolUnosPrikaz} ${jmUnosPrikaz}</td>
                <td class="num" style="font-weight:900;">${parseFloat(s.kolicina_obracun || s.kolicina || 0).toFixed(3)} ${s.jm_obracun || 'm3'}</td>
            </tr>
            `;
        }).join('');

        const html = `
            <div class="info-grid">
                <div class="info-col-left">
                    <h4>Kupac / Primalac</h4>
                    <h2>${podaci.kupac_naziv}</h2>
                    <p>Vezni dokument: <b>${podaci.broj_veze || 'N/A'}</b></p>
                </div>
                <div class="info-col-right">
                    <p>Vozač / Prevoznik: <b>${podaci.vozac || '-'}</b></p>
                    <p>Registracija: <b>${podaci.registracija || '-'}</b></p>
                    <p>Status: <b>${podaci.status || 'ISPORUČENO'}</b></p>
                </div>
            </div>
            <table>
                <thead>
                    <tr>
                        <th style="width:6%; text-align:center;">R.B.</th>
                        <th>Proizvod / Paket (Dimenzije u cm)</th>
                        <th style="text-align:center;">Količina (Unos)</th>
                        <th class="num">Obračun (m³)</th>
                    </tr>
                </thead>
                <tbody>${redovi}</tbody>
            </table>
            <div style="margin-top:15px; text-align:right; font-size:14px; font-weight:900;">
                UKUPNO OTPREMLJENO: ${ukupnoM3.toFixed(3)} m³ <span style="font-size:11px; color:#475569; font-weight:700;">(Procjena težine: ~${tezinaPdf.brutoTone.toFixed(2)} t bruto / ${tezinaPdf.netoKg} kg neto)</span>
            </div>
            ${fscBannerHtml}
            <div class="footer" style="margin-top:30px; display:flex; justify-content:space-between;">
                <div style="width:45%;"><b>Napomena:</b><br/>${podaci.napomena || 'Nema napomene.'}</div>
                <div style="width:25%; text-align:center;"><div style="border-bottom:1px solid #94a3b8; height:35px; margin-bottom:5px;"></div>Robu izdao</div>
                <div style="width:25%; text-align:center;"><div style="border-bottom:1px solid #94a3b8; height:35px; margin-bottom:5px;"></div>Robu preuzeo (Vozač)</div>
            </div>
        `;
        printDokument('OTPREMNICA', podaci.id, formatirajDatum(podaci.datum), html, '#f97316');
        setTimeout(() => { document.title = stariNaslov; }, 2000);
    };

    const stampajPackingList = async () => {
        if (stavke.length === 0) return toast.warning('Dodajte stavke prije ispisa Packing Liste!');
        const trace = await izracunajFscEudrZaOtpremnicu(stavke);
        const fscPostavke = await ucitajFscPostavke();
        const tezina = izracunajTezinuTereta(ukupnoOtpremnicaM3, vrstaDrvetaTezina, vlagaTezina);

        const redovi = stavke.map((s, i) => {
            const m3 = izracunajStavkuM3(s);
            const kg = Math.round(m3 * tezina.gustoca);
            return `
                <tr>
                    <td style="text-align:center;">${i + 1}.</td>
                    <td><b>${escapeHtml(s.paket_id || s.sifra || '-')}</b></td>
                    <td>${escapeHtml(s.naziv || '-')}</td>
                    <td style="text-align:center;">${escapeHtml(s.dimenzije || '-')} cm</td>
                    <td style="text-align:center;">${s.kolicina_unos ?? s.kolicina_obracun ?? 0} ${escapeHtml(s.jm_unos || s.jm_obracun || 'kom')}</td>
                    <td class="num"><b>${m3.toFixed(3)} m³</b></td>
                    <td class="num">${kg} kg</td>
                </tr>
            `;
        }).join('');

        const eudrHtml = trace.sumarije.length > 0 ? `
            <div style="margin-top:14px; padding:10px; border:1px solid #cbd5e1; border-radius:6px; background:#f8fafc;">
                <div style="font-size:10px; font-weight:900; text-transform:uppercase; color:#0f172a; margin-bottom:6px;">🌍 EUDR / Porijeklo Sirovina (Geolokacija sječe)</div>
                <table style="margin:0; font-size:10px;">
                    <thead><tr><th>Šumarija / Izvor</th><th>FSC Status</th><th>Certifikat</th><th>EUDR GPS / Odjel</th></tr></thead>
                    <tbody>
                        ${trace.sumarije.map((sm) => `<tr><td><b>${escapeHtml(sm.naziv)}</b></td><td>${escapeHtml(sm.fscStatus)}</td><td>${escapeHtml(sm.certBroj || '-')}</td><td>${escapeHtml([sm.gpsLokacija, sm.eudrOdjel].filter(Boolean).join(' | ') || 'Nije uneseno u EKO/FSC')}</td></tr>`).join('')}
                    </tbody>
                </table>
            </div>
        ` : '';

        const html = `
            <div class="info-grid">
                <div class="info-col-left">
                    <h4>Izvozna Specifikacija (PACKING LIST / CMR)</h4>
                    <h2>${escapeHtml(form.kupac_naziv || 'Kupac')}</h2>
                    <p>Otpremnica: <b>${escapeHtml(form.id)}</b> | Veza: <b>${escapeHtml(form.broj_veze || '-')}</b></p>
                </div>
                <div class="info-col-right">
                    <p>Vozač / Kamion: <b>${escapeHtml(form.vozac || '-')} (${escapeHtml(form.registracija || '-')})</b></p>
                    <p>Ukupna Zapremina: <b>${ukupnoOtpremnicaM3.toFixed(3)} m³ (${stavke.length} stavki/paketa)</b></p>
                    <p>Neto / Bruto Težina: <b>${tezina.netoKg} kg / ${tezina.brutoKg} kg (${tezina.brutoTone.toFixed(2)} t)</b></p>
                </div>
            </div>
            <table>
                <thead>
                    <tr><th style="width:5%; text-align:center;">#</th><th>Paket ID</th><th>Proizvod</th><th style="text-align:center;">Dimenzije</th><th style="text-align:center;">Količina</th><th class="num">Volumen</th><th class="num">Neto kg</th></tr>
                </thead>
                <tbody>${redovi}</tbody>
            </table>
            ${generisiFscPdfHtml(fscPostavke, trace.claim)}
            ${eudrHtml}
        `;
        printDokument('PACKING LIST / IZVOZ', `PL-${form.id}`, formatirajDatum(form.datum), html, '#0f766e');
    };

    const renderPoljeZaglavlja = (polje) => {
        if (polje.id === 'kupac') return (
            <div className="flex gap-2 items-center w-full min-w-0 h-full">
                <div className="flex-1 min-w-0 h-full">
                    <MasterSearch data={kupci} poljaZaPretragu={['naziv']} value={form.kupac_naziv} onSelect={k => setForm({ ...form, kupac_naziv: k.naziv })} placeholder="Odaberi kupca..." />
                </div>
                {hasKupacEdit && <button onClick={() => setShowBrziKupac(true)} className="bg-orange-600 hover:bg-orange-500 text-white px-3 h-full min-h-[45px] rounded-xl shadow-lg shrink-0 text-[10px] font-black">➕ NOVI</button>}
            </div>
        );
        if (polje.id === 'broj') return <input value={form.id} disabled={isEditingOtpremnica} onChange={e => setForm({ ...form, id: e.target.value.toUpperCase() })} className="w-full min-w-0 h-full min-h-[45px] p-3 bg-theme-card rounded-xl text-xs text-theme-text outline-none border border-theme-border font-black uppercase disabled:opacity-50" />;
        if (polje.id === 'veza') return <input value={form.broj_veze} onChange={e => setForm({ ...form, broj_veze: e.target.value.toUpperCase() })} placeholder="RN-... ili PON-..." className="w-full min-w-0 h-full min-h-[45px] p-3 bg-theme-card rounded-xl text-xs text-orange-400 outline-none border border-orange-500/30 font-black uppercase" />;
        if (polje.id === 'datum') return <DatumInput value={form.datum} onChange={e => setForm({ ...form, datum: e.target.value })} className="w-full min-w-0 h-full min-h-[45px]" />;
        if (polje.id === 'vozac') return <input value={form.vozac} onChange={e => setForm({ ...form, vozac: e.target.value })} placeholder="Ime vozača / Firma" className="w-full min-w-0 h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border" />;
        if (polje.id === 'registracija') return <input value={form.registracija} onChange={e => setForm({ ...form, registracija: e.target.value.toUpperCase() })} placeholder="npr. A12-K-345" className="w-full min-w-0 h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border uppercase" />;
        if (polje.id === 'status') return (
            <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className="w-full min-w-0 h-full min-h-[45px] p-3 bg-orange-900/20 rounded-xl text-xs text-orange-400 font-black outline-none border border-orange-500/50 cursor-pointer">
                <option value="KREIRANA">⏳ KREIRANA (U pripremi)</option>
                <option value="ISPORUČENO">✅ ISPORUČENO (Razduži lager)</option>
            </select>
        );
        return null;
    };

    const [kupacKredit, setKupacKredit] = useState(null);
    useEffect(() => {
        let cancelled = false;
        if (!form?.kupac_naziv) {
            setKupacKredit(null);
            return;
        }
        izracunajKarticuKupca(form.kupac_naziv).then((k) => {
            if (!cancelled) setKupacKredit(k);
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [form?.kupac_naziv]);

    const filtriraniSlobodniPaketi = useMemo(() => {
        if (!pretragaLagera.trim()) return slobodniPaketi;
        const q = pretragaLagera.toUpperCase().trim();
        return slobodniPaketi.filter(p =>
            (p.paket_id || '').toUpperCase().includes(q) ||
            (p.naziv_proizvoda || '').toUpperCase().includes(q) ||
            `${p.debljina}X${p.sirina}X${p.duzina}`.includes(q)
        );
    }, [slobodniPaketi, pretragaLagera]);

    const [vrstaDrvetaTezina, setVrstaDrvetaTezina] = useState('CETINARI');
    const [vlagaTezina, setVlagaTezina] = useState('SIROVO');

    const ukupnoOtpremnicaM3 = useMemo(() => stavke.reduce((s, x) => s + izracunajStavkuM3(x), 0), [stavke, katalog]);
    const tezinaKamiona = useMemo(
        () => izracunajTezinuTereta(ukupnoOtpremnicaM3, vrstaDrvetaTezina, vlagaTezina),
        [ukupnoOtpremnicaM3, vrstaDrvetaTezina, vlagaTezina]
    );

    return (
        <div className="p-4 max-w-6xl mx-auto space-y-6 font-bold animate-in fade-in pb-24" style={{ color: saas.ui.boja_slova }}>
            {showBrziKupac && <div className="fixed inset-0 z-[200] bg-[#090e17]/95 flex flex-col p-4 overflow-y-auto backdrop-blur-md"><SettingsModule onExit={() => { setShowBrziKupac(false); load(); }} lockedTab="kupci" /></div>}
            {showBrziKatalog && <div className="fixed inset-0 z-[200] bg-[#090e17]/95 flex flex-col p-4 overflow-y-auto backdrop-blur-md"><SettingsModule onExit={() => { setShowBrziKatalog(false); load(); }} lockedTab="katalog" /></div>}
            <PametniDialog {...dialog} />
            {dokazModalInfo && (
                <PotvrdaDokazModal
                    potvrda={dokazModalInfo.potvrda}
                    linkUrl={dokazModalInfo.linkUrl}
                    naslovDokumenta={dokazModalInfo.naslovDokumenta}
                    onClose={() => setDokazModalInfo(null)}
                />
            )}
            <MasterHeader header={header} setHeader={setHeader} onExit={onExit} color="text-orange-500" user={user} modulIme="otpremnice" saas={saas} hideMasina={true} />

            {/* MODAL ZA ODABIR PAKETA SA LAGERA I DJELIMIČNO RASTURANJE */}
            {showLagerModal && (
                <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-theme-card border-2 border-orange-500/50 rounded-[2rem] max-w-3xl w-full p-6 shadow-2xl max-h-[90vh] flex flex-col relative">
                        <button onClick={() => { setShowLagerModal(false); setOdabraniPaketZaUtovar(null); }} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-theme-panel border border-theme-border text-slate-400 hover:text-white flex items-center justify-center font-black">✕</button>
                        <h3 className="text-orange-400 font-black uppercase text-sm mb-4">📦 Odaberi paket sa lagera za utovar (Dimenzije u cm)</h3>

                        {!odabraniPaketZaUtovar ? (
                            <>
                                <input
                                    type="text"
                                    value={pretragaLagera}
                                    onChange={e => setPretragaLagera(e.target.value)}
                                    placeholder="🔍 Pretraži pakete po ID-u, nazivu ili dimenziji (npr. 2.4x10x400)..."
                                    className="w-full p-3.5 bg-theme-panel border border-theme-border rounded-xl text-xs text-theme-text font-black uppercase outline-none focus:border-orange-500 mb-4"
                                />
                                <div className="flex-1 overflow-y-auto space-y-2.5 pr-2 custom-scrollbar">
                                    {filtriraniSlobodniPaketi.length === 0 && <p className="text-center text-slate-500 text-xs py-10">Nema slobodnih paketa na lageru za ovaj upit.</p>}
                                    {filtriraniSlobodniPaketi.map(p => (
                                        <div key={p.paket_id} onClick={() => klikniNaPaketSaLagera(p)} className="p-4 bg-theme-panel border border-theme-border hover:border-orange-500 rounded-2xl cursor-pointer flex justify-between items-center transition-all shadow-md">
                                            <div>
                                                <span className="text-orange-400 font-black text-sm">{p.paket_id}</span>
                                                <span className="text-theme-text font-bold text-xs ml-2">{p.naziv_proizvoda}</span>
                                                <p className="text-[10px] text-amber-400 font-mono mt-1">Dimenzije: {p.debljina}x{p.sirina}x{p.duzina} cm | Na stanju: <b>{p.ukupno_kom} kom</b></p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-emerald-400 font-black text-lg">{p.ukupno_m3.toFixed(3)} m³</p>
                                                <span className="text-[9px] text-slate-400 uppercase font-black">Klikni za odabir →</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </>
                        ) : (
                            <div className="space-y-5 animate-in zoom-in-95">
                                <div className="p-4 bg-theme-panel rounded-2xl border border-orange-500/30 flex justify-between items-center">
                                    <div>
                                        <p className="text-orange-400 font-black text-base">{odabraniPaketZaUtovar.paket_id}</p>
                                        <p className="text-xs text-theme-text font-bold">{odabraniPaketZaUtovar.naziv_proizvoda} ({odabraniPaketZaUtovar.debljina}x{odabraniPaketZaUtovar.sirina}x{odabraniPaketZaUtovar.duzina} cm)</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-emerald-400 font-black text-xl">{odabraniPaketZaUtovar.ukupno_m3.toFixed(3)} m³</p>
                                        <p className="text-[10px] text-slate-400 font-bold">Na stanju: {odabraniPaketZaUtovar.ukupno_kom} kom</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        onClick={() => setModUtovaraPaketa('CIJELI')}
                                        className={`py-4 rounded-xl font-black text-xs uppercase border transition-all ${modUtovaraPaketa === 'CIJELI' ? 'bg-orange-600 text-white border-orange-400 shadow-lg' : 'bg-theme-panel text-slate-400 border-theme-border'}`}
                                    >
                                        📦 Uzimam cijeli paket ({odabraniPaketZaUtovar.ukupno_m3.toFixed(3)} m³)
                                    </button>
                                    <button
                                        onClick={() => setModUtovaraPaketa('DJELIMICNO')}
                                        className={`py-4 rounded-xl font-black text-xs uppercase border transition-all ${modUtovaraPaketa === 'DJELIMICNO' ? 'bg-amber-600 text-white border-amber-400 shadow-lg' : 'bg-theme-panel text-slate-400 border-theme-border'}`}
                                    >
                                        ✂️ Rasturam (Djelimično)
                                    </button>
                                </div>

                                {modUtovaraPaketa === 'DJELIMICNO' && (
                                    <div className="p-4 bg-amber-950/20 border border-amber-500/40 rounded-2xl space-y-3">
                                        <label className="text-[10px] text-amber-400 uppercase font-black block">Koliko skidate sa ovog paketa?</label>
                                        <div className="flex gap-2">
                                            <input
                                                type="number"
                                                value={djelimicnaKolicina}
                                                onChange={e => setDjelimicnaKolicina(e.target.value)}
                                                placeholder="Unesi količinu (npr. 5)..."
                                                className="flex-1 min-w-0 p-3.5 bg-theme-panel border border-amber-500/50 rounded-xl text-sm text-theme-text font-black text-center outline-none"
                                            />
                                            <select
                                                value={djelimicnaJm}
                                                onChange={e => setDjelimicnaJm(e.target.value)}
                                                className="w-28 shrink-0 p-3.5 bg-theme-panel border border-amber-500/50 rounded-xl text-xs text-amber-400 font-black uppercase outline-none"
                                            >
                                                <option value="kom">kom</option>
                                                <option value="m3">m³</option>
                                                <option value="m2">m²</option>
                                                <option value="m1">m1</option>
                                            </select>
                                        </div>
                                        <div className="flex justify-between text-xs pt-2 border-t border-amber-500/20">
                                            <span className="text-slate-400">Obračun za otpremu: <b className="text-emerald-400">{izracunajDjelimicniM3.toFixed(3)} m³</b></span>
                                            <span className="text-slate-400">Ostaje na lageru: <b className="text-amber-400">{Math.max(0, odabraniPaketZaUtovar.ukupno_m3 - izracunajDjelimicniM3).toFixed(3)} m³</b></span>
                                        </div>
                                    </div>
                                )}

                                <div className="flex gap-3 pt-2">
                                    <button onClick={() => setOdabraniPaketZaUtovar(null)} className="flex-1 py-3.5 bg-theme-panel text-slate-400 rounded-xl font-black text-xs uppercase border border-theme-border">← Nazad na listu</button>
                                    <button onClick={potvrdiUtovarPaketa} className="flex-[2] py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-xs uppercase shadow-lg">✅ Dodaj na Otpremnicu</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            <div className="flex bg-theme-panel p-1.5 rounded-2xl border border-theme-border shadow-inner">
                <button onClick={() => { setTab('nova'); if (!isEditingOtpremnica) resetFormu(); }} className={`flex-1 py-3 rounded-xl text-[10px] uppercase transition-all font-black ${tab === 'nova' ? 'bg-orange-600 text-white shadow-lg' : 'text-theme-muted hover:bg-theme-card hover:text-theme-text'}`}>{isEditingOtpremnica ? '✏️ Ažuriranje Otpremnice' : '➕ Nova Otpremnica'}</button>
                <button onClick={() => { setTab('lista'); load(); }} className={`flex-1 py-3 rounded-xl text-[10px] uppercase transition-all font-black ${tab === 'lista' ? 'bg-orange-600 text-white shadow-lg' : 'text-theme-muted hover:bg-theme-card hover:text-theme-text'}`}>📋 Arhiva Otpremnica ({otpremnice.length})</button>
            </div>

            {tab === 'nova' ? (
                <div className="space-y-4 animate-in slide-in-from-left max-w-4xl mx-auto">
                    {!isEditingOtpremnica && (
                        <div className="bg-theme-card border border-orange-500/40 p-6 rounded-box shadow-xl relative z-[60]" style={{ backgroundColor: saas.ui.boja_kartice }}>
                            <label className="text-[10px] text-orange-400 uppercase font-black mb-2 block ml-2">⚡ Povuci podatke iz Radnog Naloga ili Ponude</label>
                            <OTP_SearchableNalog nalozi={nalozi} ponude={ponude} value={skenerInput} onChange={handleVezaInput} onScanClick={() => { setScanTarget('nalog'); setIsScanning(true); }} />
                        </div>
                    )}

                    <div className={`p-6 rounded-box border-2 shadow-2xl space-y-4 transition-all relative z-[40] ${saas.isEditMode ? 'border-dashed border-amber-500 bg-black/20' : 'border-orange-500/30 bg-theme-card'}`} style={{ backgroundColor: saas.ui.boja_kartice }}>
                        <div className="flex justify-between items-center mb-2 border-b border-theme-border/50 pb-2">
                            <h3 className="text-orange-500 font-black uppercase text-xs">1. Zaglavlje Otpremnice i Prevoz</h3>
                            <div className="flex gap-2">
                                {isEditingOtpremnica && <button onClick={kreirajPDF} className="text-[10px] bg-theme-panel text-theme-text border border-slate-600 px-4 py-1.5 rounded-xl uppercase hover:bg-white hover:text-black transition-all font-black">🖨️ Isprintaj PDF</button>}
                                {isEditingOtpremnica && <button onClick={resetFormu} className="text-[10px] bg-red-900/30 text-red-400 px-3 py-1.5 rounded-xl uppercase">Odustani ✕</button>}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-start">
                            {aktivnaPolja.map((polje, index) => {
                                const responsiveSpan = polje.span === 'col-span-4' ? 'col-span-1 md:col-span-4' : (polje.span === 'col-span-2' ? 'col-span-1 md:col-span-2' : 'col-span-1');
                                return (
                                    <div
                                        key={polje.id}
                                        className={`relative flex flex-col ${responsiveSpan} min-w-0 transition-all ${saas.isEditMode ? 'border-2 border-dashed border-amber-500 p-2 rounded-xl bg-black/20' : ''}`}
                                        style={{ zIndex: 50 - index }}
                                        draggable={saas.isEditMode}
                                        onDragStart={(e) => handleDragStart(e, index)}
                                        onDragEnter={(e) => handleDragEnter(e, index)}
                                        onDragEnd={handleDrop}
                                        onDragOver={(e) => e.preventDefault()}
                                        onMouseUp={(e) => spremiDimenzije(e, index)}
                                    >
                                        {polje.label && <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">{polje.label}</label>}
                                        <div className="w-full min-w-0 flex-1">{renderPoljeZaglavlja(polje)}</div>
                                    </div>
                                );
                            })}
                        </div>
                        {form.kupac_naziv && kupacKredit && (
                            <div data-testid="otpremnica-kredit-bar" className={`mt-2 p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] font-black ${kupacKredit.zahtijevaBlokadu ? 'bg-red-950/35 border-red-500/60 text-red-300' : kupacKredit.prekoracenLimit || kupacKredit.kasniPrekoLimita ? 'bg-amber-950/30 border-amber-500/50 text-amber-300' : 'bg-theme-panel border-theme-border text-theme-text'}`}>
                                <div className="flex flex-wrap items-center gap-3">
                                    <span>💳 Otvoreni dug: <b className={kupacKredit.otvoreniDugKM > 0 ? 'text-amber-400' : 'text-emerald-400'}>{kupacKredit.otvoreniDugKM.toFixed(2)} KM</b></span>
                                    {kupacKredit.limitPostavka?.limitKM > 0 && (
                                        <span>Limit: <b className="text-blue-400">{kupacKredit.limitPostavka.limitKM.toFixed(2)} KM</b></span>
                                    )}
                                    {kupacKredit.dospjeliDugKM > 0 && (
                                        <span className="text-red-400">⚠️ Dospjelo: {kupacKredit.dospjeliDugKM.toFixed(2)} KM (max {kupacKredit.maxKasnjenjeKupca}d)</span>
                                    )}
                                    {kupacKredit.zahtijevaBlokadu && (
                                        <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[9px] uppercase">🔒 Blokada otpreme aktivna</span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => window.dispatchEvent(new CustomEvent('otvori_karticu_kupca', { detail: { kupacNaziv: form.kupac_naziv } }))}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/40 text-[9px] font-black uppercase transition-all"
                                >
                                    💳 Kartica & Aging
                                </button>
                            </div>
                        )}
                    </div>

                    {/* DODAVANJE SA LAGERA ILI RUČNO */}
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-2xl space-y-4 relative z-[30]" style={{ backgroundColor: saas.ui.boja_kartice }}>
                        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-theme-border pb-4">
                            <h3 className="text-orange-400 font-black uppercase text-xs">2. Utovar Paketa sa Lagera ili Ručni Unos (cm)</h3>
                            <button onClick={() => setShowLagerModal(true)} className="px-5 py-3 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-black text-xs uppercase shadow-lg transition-all">
                                📦 + Dodaj sa lagera ({slobodniPaketi.length} slobodnih)
                            </button>
                        </div>

                        <div className="flex gap-2 items-stretch">
                            <div className="flex-1 min-w-0">
                                <MasterSearch
                                    data={slobodniPaketi}
                                    poljaZaPretragu={['paket_id', 'naziv_proizvoda', 'broj_veze', 'masina']}
                                    value={paketScanInput}
                                    onChange={(v) => setPaketScanInput(v)}
                                    onSelect={(p) => { setPaketScanInput(''); klikniNaPaketSaLagera(p); setShowLagerModal(true); }}
                                    onEnterNoMatch={(val) => skenirajPaketDirektno(val)}
                                    onScanClick={() => { setScanTarget('paket'); setIsScanning(true); }}
                                    placeholder="Skeniraj ili pretraži slobodan paket na lageru (ID, proizvod, dimenzija, RN)..."
                                    filterFn={(p, normQ) => {
                                        const tokeni = normQ.split(/\s+/).filter(Boolean);
                                        const hay = normalizujZaPretragu(`${p.paket_id || ''} ${p.naziv_proizvoda || ''} ${p.debljina || ''}x${p.sirina || ''}x${p.duzina || ''} ${p.broj_veze || ''} ${p.masina || ''}`);
                                        return tokeni.every((t) => hay.includes(t));
                                    }}
                                    renderItem={(p) => (
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="text-xs font-black text-orange-400">{p.paket_id} <span className="text-theme-text ml-1">{p.naziv_proizvoda}</span></div>
                                                <div className="text-[10px] text-theme-muted mt-0.5">📐 {p.debljina}x{p.sirina}x{p.duzina} cm {p.broj_veze ? `• ${p.broj_veze}` : ''}</div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="text-xs font-black text-emerald-400">{Number(p.ukupno_m3 || 0).toFixed(3)} m³</div>
                                                <div className="text-[10px] font-bold text-amber-400">{p.ukupno_kom} kom</div>
                                            </div>
                                        </div>
                                    )}
                                />
                            </div>
                            <button type="button" onClick={() => skenirajPaketDirektno(paketScanInput)} className="px-5 bg-theme-panel border border-orange-500/40 text-orange-400 hover:bg-orange-600 hover:text-white rounded-xl text-xs font-black uppercase shrink-0">Pronađi</button>
                        </div>

                        <div className="pt-2 border-t border-theme-border/50">
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Ručni odabir artikla iz kataloga (Dimenzije u cm)</label>
                            <div className="flex gap-2 items-center w-full min-w-0">
                                <div className="flex-1 min-w-0">
                                    <MasterSearch
                                        data={katalog}
                                        poljaZaPretragu={['sifra', 'naziv']}
                                        value={stavkaForm.sifra_unos}
                                        onSelect={handleProizvodSelect}
                                        placeholder="Pronađi šifru ili naziv..."
                                    />
                                </div>
                                {hasKatalogEdit && <button onClick={() => setShowBrziKatalog(true)} className="bg-amber-600 hover:bg-amber-500 text-white px-3 py-3 rounded-xl text-[10px] font-black shrink-0">➕ NOVI</button>}
                            </div>

                            {trenutniProizvod && (
                                <div className="mt-3 p-4 bg-orange-950/10 border border-orange-500/30 rounded-2xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                    <div className="md:col-span-5 min-w-0">
                                        <label className="text-[8px] text-slate-400 uppercase block mb-1">Unos: Količina i Jedinica</label>
                                        <div className="flex gap-1.5">
                                            <input type="number" value={stavkaForm.kolicina_unos} onChange={e => setStavkaForm({ ...stavkaForm, kolicina_unos: e.target.value })} placeholder="Količina" className="flex-1 min-w-0 p-3 bg-theme-panel rounded-xl text-sm text-theme-text font-black text-center border border-theme-border outline-none" />
                                            <select value={stavkaForm.jm_unos} onChange={e => setStavkaForm({ ...stavkaForm, jm_unos: e.target.value })} className="w-24 shrink-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text font-black border border-theme-border uppercase">
                                                <option value="kom">kom</option><option value="m3">m³</option><option value="m2">m²</option><option value="m1">m1</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div className="md:col-span-5 min-w-0">
                                        <label className="text-[8px] text-slate-400 uppercase block mb-1">Obračun (m³)</label>
                                        <div className="flex gap-1.5">
                                            <input type="number" value={stavkaForm.kolicina_obracun} onChange={e => setStavkaForm({ ...stavkaForm, kolicina_obracun: e.target.value })} className="flex-1 min-w-0 p-3 bg-theme-panel rounded-xl text-sm text-emerald-400 font-black text-center border border-theme-border outline-none" />
                                            <select value={stavkaForm.jm_obracun} onChange={e => setStavkaForm({ ...stavkaForm, jm_obracun: e.target.value })} className="w-24 shrink-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text font-black border border-theme-border uppercase">
                                                <option value="m3">m³</option><option value="kom">kom</option><option value="m2">m²</option><option value="m1">m1</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div className="md:col-span-2">
                                        <button onClick={dodajRucnuStavku} className="w-full py-3.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-black text-xs uppercase shadow-lg">Dodaj +</button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {stavke.length > 0 && (
                        <div className="bg-theme-card p-6 rounded-box border border-orange-500/30 shadow-2xl space-y-4" style={{ backgroundColor: saas.ui.boja_kartice }}>
                            <div className="flex flex-wrap justify-between items-center gap-2">
                                <h3 className="text-orange-400 font-black uppercase text-xs">3. Stavke na Otpremnici ({stavke.length})</h3>
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        data-testid="otpremnica-packing-list-btn"
                                        onClick={stampajPackingList}
                                        className="bg-teal-600/20 hover:bg-teal-600 text-teal-400 hover:text-white px-3 py-1.5 rounded-xl text-[10px] uppercase font-black border border-teal-500/40 transition-all"
                                        title="Izvozna Packing Lista sa težinom kamiona, FSC i EUDR porijeklom"
                                    >
                                        📦 Packing List (FSC/EUDR)
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="otpremnica-whatsapp-btn"
                                        onClick={() => {
                                            const kObj = kupci.find(k => k.naziv === form.kupac_naziv);
                                            posaljiDokumentWhatsApp({ tip: 'OTPREMNICA', broj: form.id, datum: form.datum, kupac: form.kupac_naziv, stavke, ukupnoTekst: `${ukupnoOtpremnicaM3.toFixed(3)} m³ (~${tezinaKamiona.brutoTone} t)`, napomena: form.napomena }, kObj?.rabati_jsonb?.kontakt?.telefon || '');
                                        }}
                                        className="bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white px-3 py-1.5 rounded-xl text-[10px] uppercase font-black border border-emerald-500/40 transition-all"
                                    >
                                        💬 WhatsApp
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="otpremnica-email-btn"
                                        onClick={() => {
                                            const kObj = kupci.find(k => k.naziv === form.kupac_naziv);
                                            posaljiDokumentEmail({ tip: 'OTPREMNICA', broj: form.id, datum: form.datum, kupac: form.kupac_naziv, stavke, ukupnoTekst: `${ukupnoOtpremnicaM3.toFixed(3)} m³ (~${tezinaKamiona.brutoTone} t)`, napomena: form.napomena }, kObj?.rabati_jsonb?.kontakt?.email || '');
                                        }}
                                        className="bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white px-3 py-1.5 rounded-xl text-[10px] uppercase font-black border border-blue-500/40 transition-all"
                                    >
                                        ✉️ Email
                                    </button>
                                    <span className="text-emerald-400 font-black text-base ml-1">Ukupno: {ukupnoOtpremnicaM3.toFixed(3)} m³</span>
                                </div>
                            </div>

                            {/* 🚚 KALKULATOR TONAŽE KAMIONA (ZAŠTITA OD PRETOVARA > 24t) */}
                            <div data-testid="otpremnica-tezina-bar" className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs font-black ${tezinaKamiona.pretovar ? 'bg-red-950/40 border-red-500 text-red-300 animate-pulse' : tezinaKamiona.blizuLimita ? 'bg-amber-950/30 border-amber-500/60 text-amber-300' : 'bg-theme-panel border-theme-border text-theme-text'}`}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span>🚚 Težina tereta:</span>
                                    <select value={vrstaDrvetaTezina} onChange={(e) => setVrstaDrvetaTezina(e.target.value)} className="px-2 py-1 rounded-lg bg-theme-card border border-theme-border text-[10px] font-black text-theme-text">
                                        {Object.entries(GUSTOCA_DRVETA_KG_M3).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                                    </select>
                                    <select value={vlagaTezina} onChange={(e) => setVlagaTezina(e.target.value)} className="px-2 py-1 rounded-lg bg-theme-card border border-theme-border text-[10px] font-black text-theme-text">
                                        <option value="SIROVO">Sirovo</option>
                                        <option value="PROSUSENO">Prosušeno (AD)</option>
                                        <option value="SUSENO">Sušeno (KD 10-12%)</option>
                                    </select>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span>Neto: <b data-no-bhs-format="true" className="text-sky-400">{formatBrojBHS(tezinaKamiona.netoKg, 0)} kg</b></span>
                                    <span>Bruto: <b className={tezinaKamiona.pretovar ? 'text-red-400' : 'text-emerald-400'}>{tezinaKamiona.brutoTone.toFixed(2)} t</b> / 24.0 t</span>
                                    {tezinaKamiona.pretovar && <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[9px] uppercase">🚨 PRETOVAR KAMIONA!</span>}
                                </div>
                            </div>

                            <div className="space-y-2">
                                {stavke.map((s, idx) => (
                                    <div key={s.id || idx} onClick={() => urediStavku(s)} className="p-3.5 bg-theme-panel border border-theme-border rounded-xl flex justify-between items-center cursor-pointer hover:border-orange-500 transition-all group">
                                        <div>
                                            <p className="text-theme-text text-xs font-black">{s.naziv}</p>
                                            <p className="text-[10px] text-slate-400 uppercase mt-0.5">
                                                Šifra/Paket: <b>{s.paket_id || s.sifra}</b> {s.dimenzije ? `| Dimenzije: ${s.dimenzije} cm` : ''} | Unos: {s.kolicina_unos} {s.jm_unos}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-4">
                                            <span className="text-emerald-400 font-black text-sm">{parseFloat(s.kolicina_obracun || 0).toFixed(3)} {s.jm_obracun || 'm3'}</span>
                                            <button onClick={(e) => { e.stopPropagation(); ukloniStavku(s.id); }} className="text-red-500 hover:bg-red-500/20 px-2.5 py-1 rounded-lg font-black">✕</button>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <textarea value={form.napomena} onChange={e => setForm({ ...form, napomena: e.target.value })} placeholder="Napomena uz otpremnicu..." className="w-full p-4 bg-theme-panel border border-theme-border rounded-xl text-xs text-theme-text outline-none" rows="2"></textarea>
                            <button onClick={snimiOtpremnicu} className="w-full py-5 bg-orange-600 hover:bg-orange-500 text-white font-black rounded-2xl uppercase text-sm shadow-xl tracking-widest transition-all">
                                {isEditingOtpremnica ? '✅ Snimi Izmjene Otpremnice' : '🚛 Snimi i Zaključi Otpremnicu'}
                            </button>
                        </div>
                    )}
                </div>
            ) : (
                <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-2xl space-y-4 animate-in slide-in-from-right">
                    <h3 className="text-orange-400 font-black uppercase text-xs mb-4">📋 Arhiva Otpremnica ({otpremnice.length})</h3>
                    {loadingData && <p className="text-center text-orange-400 text-xs py-6 animate-pulse">Učitavam otpremnice...</p>}
                    {!loadingData && otpremnice.length === 0 && <p className="text-center text-slate-500 text-xs py-10 border-2 border-dashed border-theme-border rounded-xl">Nema evidentiranih otpremnica.</p>}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                        {otpremnice.map(o => {
                            const ukM3 = (o.stavke_jsonb || []).reduce((s, x) => s + izracunajStavkuM3(x), 0);
                            const pot = potvrdeMapa[kljucPotvrdeDokumenta('otpremnica', o.id)];
                            return (
                                <div key={o.id} onClick={() => pokreniIzmjenuOtpremnice(o)} className="p-4 bg-theme-panel border border-theme-border hover:border-orange-500 rounded-2xl cursor-pointer transition-all shadow-md flex flex-col justify-between">
                                    <div className="flex justify-between items-start border-b border-theme-border pb-2 mb-2">
                                        <div>
                                            <p className="text-orange-400 font-black text-sm">{o.id}</p>
                                            <p className="text-theme-text font-bold text-xs mt-1">{o.kupac_naziv}</p>
                                            {o.vozac && <p className="text-[10px] text-slate-400 mt-0.5">🚛 Vozač: {o.vozac} {o.registracija ? `(${o.registracija})` : ''}</p>}
                                            {pot && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => otvoriDokazIliLinkOtpremnice(o, e)}
                                                    className="mt-1.5 text-[9px] px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-black uppercase hover:bg-emerald-600 hover:text-white transition-all"
                                                >
                                                    {pot.nacin_potvrde === 'INTERNA_POTVRDA_ERP'
                                                        ? `✅ Isporučeno & Prihvaćeno (${pot.potvrdio_ime})`
                                                        : `🔐 Kupac potvrdio: ${pot.potvrdio_ime}`}
                                                </button>
                                            )}
                                        </div>
                                        <div className="text-right">
                                            <span className={`text-[9px] px-2 py-0.5 rounded font-black uppercase ${pot ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-400/50' : o.status === 'ISPORUČENO' ? 'bg-emerald-900/30 text-emerald-400 border border-emerald-500/30' : 'bg-amber-900/30 text-amber-400 border border-amber-500/30'}`}>
                                                {pot ? 'PRIHVAĆENO ✅' : (o.status || 'ISPORUČENO')}
                                            </span>
                                            <p className="text-emerald-400 font-black text-base mt-1">{ukM3.toFixed(3)} m³</p>
                                            <p className="text-[9px] text-slate-500">{formatirajDatum(o.datum)}</p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap justify-between items-center gap-1.5 mt-2">
                                        {!pot ? (
                                            <button
                                                type="button"
                                                disabled={!imaDozvoluPotvrdeOtpremnice}
                                                data-testid={`otpremnica-potvrdi-interno-${o.id}`}
                                                onClick={(e) => potvrdiOtpremnicuInterno(o, e)}
                                                className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase transition-all ${
                                                    imaDozvoluPotvrdeOtpremnice
                                                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
                                                        : 'bg-theme-card border border-theme-border text-slate-400 opacity-60 cursor-not-allowed'
                                                }`}
                                                title={
                                                    imaDozvoluPotvrdeOtpremnice
                                                        ? 'Potvrdi u ERP-u da je roba isporučena i prihvaćena'
                                                        : `Samo osobe sa ovlaštenjem "${DOZVOLA_POTVRDA_OTPREMNICE}" u Podešavanjima mogu potvrditi prihvatanje`
                                                }
                                            >
                                                {imaDozvoluPotvrdeOtpremnice ? '✅ Potvrdi Isporučeno & Prihvaćeno' : '🔒 Potvrdi (Samo ovlašteni)'}
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={(e) => otvoriDokazIliLinkOtpremnice(o, e)}
                                                className="px-2.5 py-1.5 bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all"
                                            >
                                                🛡️ Certifikat Potvrde
                                            </button>
                                        )}
                                        <div className="flex items-center gap-1.5 ml-auto">
                                            <button type="button" onClick={(e) => podijeliOtpremnicuKupcu(o, 'whatsapp', e)} title="Pošalji kupcu na WhatsApp sa linkom za potvrdu" className="px-2.5 py-1.5 bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white rounded-lg text-[9px] font-black uppercase">💬 WA</button>
                                            <button type="button" onClick={(e) => podijeliOtpremnicuKupcu(o, 'email', e)} title="Pošalji kupcu na Email sa linkom za potvrdu" className="px-2.5 py-1.5 bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600 hover:text-white rounded-lg text-[9px] font-black uppercase">✉️ Mail</button>
                                            <button type="button" onClick={(e) => otvoriDokazIliLinkOtpremnice(o, e)} title="QR link za kupčevu potvrdu na mobitelu" className="px-2.5 py-1.5 bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:bg-sky-600 hover:text-white rounded-lg text-[9px] font-black uppercase">🔗 Link</button>
                                            <button type="button" onClick={(e) => { e.stopPropagation(); kreirajPDFPrivremeni(o); }} className="px-2.5 py-1.5 bg-theme-card border border-theme-border text-theme-text hover:bg-white hover:text-black rounded-lg text-[9px] font-black uppercase">🖨️ PDF</button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {isScanning && <ScannerOverlay onScan={(text) => {
                if (scanTarget === 'paket') skenirajPaketDirektno(text);
                else ucitajVezniDokument(text);
                setIsScanning(false);
            }} onClose={() => setIsScanning(false)} />}
        </div>
    );
}
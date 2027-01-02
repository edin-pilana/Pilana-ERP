"use client";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../utils/supabaseClient';
import MasterHeader from '../components/MasterHeader';
import MasterSearch, { normalizujZaPretragu } from '../components/MasterSearch';
import PametniDialog from '../components/PametniDialog';
import ScannerOverlay from '../components/ScannerOverlay';
import DimBox from '../components/DimBox';
import { printDeklaracijaPaketa, printFaznaDeklaracijaPaketa } from '../utils/printHelpers';
import { formatBrojBHS } from '../utils/dateHelpers';
import { dodajUOfflineRed, daLiJeOffline, daLiJeMreznaGreska } from '../utils/offlineQueue';
import { useSaaS } from '../utils/useSaaS';
import { toast } from 'sonner';

function formatirajJmLabel(jm) {
    const clean = String(jm || 'kom').toLowerCase().trim();
    if (clean === 'm3') return 'm³';
    if (clean === 'm2') return 'm²';
    if (clean === 'm1') return 'm1';
    return clean;
}

function formatirajBrojZaJm(val, jm) {
    const num = parseFloat(val || 0);
    if (isNaN(num)) return '0';
    const clean = String(jm || 'kom').toLowerCase().trim();
    if (clean === 'kom') return formatBrojBHS(num, Number.isInteger(num) ? 0 : 2, { minDecimale: 0 });
    if (clean === 'm3') return formatBrojBHS(num, 3, { minDecimale: 3 });
    return formatBrojBHS(num, 2, { minDecimale: 0 });
}

// Precizna konverzija jednog reda paketa u m³, kom, m², m1 bez miješanja jedinica
function izracunajMjereRedaPaketa(p) {
    const v = parseFloat(p?.debljina) || 0;
    const s = parseFloat(p?.sirina) || 0;
    const d = parseFloat(p?.duzina) || 0;
    const vol1 = (v > 0 && s > 0 && d > 0) ? (v / 100) * (s / 100) * (d / 100) : 0;
    const area1 = (s > 0 && d > 0) ? (s / 100) * (d / 100) : 0;
    const len1 = d > 0 ? (d / 100) : 0;

    const jm = String(p?.jm || 'kom').toLowerCase().trim();
    const ulaz = parseFloat(p?.kolicina_ulaz ?? p?.komada ?? 0) || 0;
    let m3 = parseFloat(p?.kolicina_final ?? p?.kolicina_m3 ?? 0) || 0;

    let kom = 0;
    if (jm === 'kom') {
        kom = ulaz;
        if (m3 <= 0 && vol1 > 0) m3 = kom * vol1;
    } else if (jm === 'm3') {
        if (m3 <= 0) m3 = ulaz;
        kom = vol1 > 0 ? (m3 / vol1) : 0;
    } else if (jm === 'm2') {
        if (m3 <= 0 && v > 0) m3 = ulaz * (v / 100);
        kom = area1 > 0 ? (ulaz / area1) : (vol1 > 0 ? m3 / vol1 : 0);
    } else if (jm === 'm1') {
        if (m3 <= 0 && v > 0 && s > 0) m3 = ulaz * (v / 100) * (s / 100);
        kom = len1 > 0 ? (ulaz / len1) : (vol1 > 0 ? m3 / vol1 : 0);
    } else {
        kom = ulaz;
    }

    const m2 = area1 > 0 ? kom * area1 : (v > 0 ? m3 / (v / 100) : 0);
    const m1 = len1 > 0 ? kom * len1 : 0;
    return { m3, kom, m2, m1, vol1, area1, len1, jm };
}

function pretvoriM3UJedinicu(m3Val, ciljnaJm, deb, sir, duz) {
    const v = parseFloat(deb) || 0;
    const s = parseFloat(sir) || 0;
    const d = parseFloat(duz) || 0;
    const jm = String(ciljnaJm || 'm3').toLowerCase().trim();
    const vol1 = (v > 0 && s > 0 && d > 0) ? (v / 100) * (s / 100) * (d / 100) : 0;
    if (jm === 'm3') return m3Val;
    if (jm === 'kom') return vol1 > 0 ? (m3Val / vol1) : 0;
    if (jm === 'm2') return v > 0 ? (m3Val / (v / 100)) : 0;
    if (jm === 'm1') return (v > 0 && s > 0) ? (m3Val / ((v / 100) * (s / 100))) : 0;
    return m3Val;
}

function sumirajStavkePaketa(stavke = []) {
    const jmMapa = {};
    let ukupnoM3 = 0;

    (stavke || []).forEach((s) => {
        const m3 = parseFloat(s.kolicina_final ?? s.kolicina_m3 ?? 0) || 0;
        ukupnoM3 += m3;

        const jmKey = String(s.jm || 'kom').toLowerCase().trim();
        const ulaz = parseFloat(s.kolicina_ulaz ?? 0);
        // Ako je jm='m3', stvarna kubikaža je u kolicina_final (štiti od starih zapisa gdje je kolicina_ulaz ostao u komadima)
        if (jmKey === 'm3') {
            if (m3 > 0) jmMapa['m3'] = (jmMapa['m3'] || 0) + m3;
            else if (!isNaN(ulaz) && ulaz > 0) jmMapa['m3'] = (jmMapa['m3'] || 0) + ulaz;
        } else if (!isNaN(ulaz) && ulaz > 0) {
            jmMapa[jmKey] = (jmMapa[jmKey] || 0) + ulaz;
        } else if (m3 > 0) {
            jmMapa['m3'] = (jmMapa['m3'] || 0) + m3;
        }
    });

    const redoslijed = ['kom', 'm2', 'm1', 'm3'];
    const jmGrupe = Object.keys(jmMapa)
        .sort((a, b) => {
            const ia = redoslijed.indexOf(a);
            const ib = redoslijed.indexOf(b);
            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .map((jm) => ({
            jm,
            kolicina: jmMapa[jm],
            label: `${formatirajBrojZaJm(jmMapa[jm], jm)} ${formatirajJmLabel(jm)}`,
        }));

    return {
        brojStavki: (stavke || []).length,
        ukupnoM3,
        jmGrupe,
        unesenoTekst: jmGrupe.length > 0 ? jmGrupe.map((g) => g.label).join(' + ') : '',
    };
}

function SaaS_DnevnikMasine({ modul, header, user, saas, updatePolje, toggleVelicina, spremiDimenzije, handleDragStart, handleDragEnter, handleDrop, prikaziDialog, zatvoriDialog }) {
    const [logovi, setLogovi] = useState([]);
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const [form, setForm] = useState({ vrijeme_od: t, vrijeme_do: '', zastoj_min: '', napomena: '' });

    useEffect(() => { loadLogove(); }, [header]);
    const loadLogove = async () => {
        if (!header || !header.datum || !header.masina) return;
        const { data } = await supabase.from('dnevnik_masine').select('*').eq('datum', header.datum).eq('masina', header.masina).eq('modul', modul).order('vrijeme_od', { ascending: false });
        if (data) setLogovi(data);
    };
    const snimiZastojIliRad = async () => {
        if (!header?.masina) return toast.warning("Prvo odaberite mašinu u zaglavlju!");
        if (!form.vrijeme_od) return toast.warning("Vrijeme početka je obavezno!");
        const siroviZastoj = String(form.zastoj_min ?? '').trim();
        const zastojNum = siroviZastoj === '' ? 0 : Number(siroviZastoj);
        if (isNaN(zastojNum) || !isFinite(zastojNum) || zastojNum < 0 || zastojNum > 1440 || /[eE]/.test(siroviZastoj)) {
            return toast.error("Zastoj mora biti ispravan broj minuta između 0 i 1440 (negativne i nerealne vrijednosti nisu dozvoljene)!");
        }
        if (form.vrijeme_do && form.vrijeme_do < form.vrijeme_od) {
            return toast.error("Vrijeme završetka ne može biti prije vremena početka!");
        }
        const payload = { datum: header.datum, masina: header.masina, modul: modul, vrijeme_od: form.vrijeme_od, vrijeme_do: form.vrijeme_do || null, zastoj_min: Math.round(zastojNum), napomena: form.napomena, snimio: user?.ime_prezime || 'Nepoznat' };
        const { error } = await supabase.from('dnevnik_masine').insert([payload]);
        if (error) return toast.error("Greška pri snimanju: " + error.message);
        toast.success("Zapis o radu/zastoju uspješno dodan!");
        setForm({ vrijeme_od: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), vrijeme_do: '', zastoj_min: '', napomena: '' });
        loadLogove();
    };

    const obrisiLog = (id) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje zapisa zastoja',
            poruka: 'Da li ste sigurni da želite obrisati ovaj zapis iz dnevnika mašine?',
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                await supabase.from('dnevnik_masine').delete().eq('id', id);
                loadLogove();
                zatvoriDialog();
                toast.info("Zapis obrisan iz dnevnika.");
            },
            onCancel: zatvoriDialog
        });
    };

    const siroviZastojLive = String(form.zastoj_min ?? '').trim();
    const zastojNumLive = siroviZastojLive === '' ? 0 : Number(siroviZastojLive);
    const zastojNeispravan = siroviZastojLive !== '' && (isNaN(zastojNumLive) || !isFinite(zastojNumLive) || zastojNumLive < 0 || zastojNumLive > 1440 || /[eE]/.test(siroviZastojLive));
    const vrijemeNeispravno = Boolean(form.vrijeme_do && form.vrijeme_od && form.vrijeme_do < form.vrijeme_od);

    const renderDnevnikPolje = (polje) => {
        if (polje.id === 'pocetak') return <input type="time" value={form.vrijeme_od} onChange={e => setForm({ ...form, vrijeme_od: e.target.value })} className="w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-theme-accent shadow-inner" />;
        if (polje.id === 'kraj') return <input type="time" value={form.vrijeme_do} onChange={e => setForm({ ...form, vrijeme_do: e.target.value })} className={`w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border outline-none shadow-inner ${vrijemeNeispravno ? 'border-red-500 ring-2 ring-red-500/40' : 'border-theme-border focus:border-theme-accent'}`} />;
        if (polje.id === 'zastoj') return (
            <div className="w-full flex flex-col">
                <input type="number" min="0" max="1440" value={form.zastoj_min} onChange={e => setForm({ ...form, zastoj_min: e.target.value })} placeholder="0" className={`w-full h-full min-h-[45px] p-3 rounded-xl text-xs font-black border outline-none shadow-inner text-center ${zastojNeispravan ? 'bg-red-950/60 text-red-300 border-red-500 ring-2 ring-red-500/50' : 'bg-red-900/20 text-red-400 border-red-500/50'}`} />
                {zastojNeispravan && <span className="text-[9px] text-red-400 font-black mt-1 text-center">⚠️ 0–1440 min!</span>}
            </div>
        );
        if (polje.id === 'napomena') return <input type="text" value={form.napomena} onChange={e => setForm({ ...form, napomena: e.target.value })} placeholder="Održavanje, kvar..." className="w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-theme-accent shadow-inner" />;
        return null;
    };

    const legacyCardBg = saas.ui.boja_kartice && saas.ui.boja_kartice !== '#1e293b' ? saas.ui.boja_kartice : undefined;

    return (
        <div data-ds="card" className={`bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-[var(--radius-box)] border shadow-2xl space-y-4 transition-all ${saas.isEditMode ? 'ring-2 ring-amber-500 border-amber-500/50' : 'border-theme-border'}`} style={legacyCardBg ? { backgroundColor: legacyCardBg } : undefined}>
            <h3 className="text-theme-accent font-black uppercase text-xs tracking-widest">⚙️ Evidencija rada i zastoja mašine</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 bg-theme-panel p-4 rounded-2xl border border-theme-accent/40 items-start shadow-inner">
                {(saas.ui.polja_dnevnik || []).map((polje, index) => {
                    const responsiveSpan = polje.span === 'col-span-4' ? 'col-span-1 sm:col-span-2 md:col-span-4' : (polje.span === 'col-span-2' ? 'col-span-1 sm:col-span-2 md:col-span-2' : 'col-span-1');
                    return (
                        <div key={polje.id} className={`relative flex flex-col ${responsiveSpan} w-full transition-all ${saas.isEditMode ? 'border-2 border-dashed border-amber-500 p-2 rounded-xl bg-black/20 resize overflow-auto' : ''}`} style={{ maxWidth: '100%', ...(saas.isEditMode ? { minWidth: '100px', minHeight: '80px', width: polje.customWidth || undefined, height: polje.customHeight || undefined } : {}) }} draggable={saas.isEditMode} onDragStart={(e) => handleDragStart(e, index, 'polja_dnevnik')} onDragEnter={(e) => handleDragEnter(e, index)} onDragEnd={() => handleDrop('polja_dnevnik')} onDragOver={(e) => e.preventDefault()} onMouseUp={(e) => spremiDimenzije(e, index, 'polja_dnevnik')}>
                            {saas.isEditMode && (<div className="flex justify-between items-center mb-2 shrink-0"><span className="text-[9px] text-amber-500 uppercase font-black cursor-move">☰</span><button onClick={() => toggleVelicina(index, 'polja_dnevnik')} className="text-[8px] text-amber-500 font-black bg-amber-500/20 px-2 py-1 rounded">ŠIRINA: {polje.span === 'col-span-4' ? '100%' : polje.span === 'col-span-2' ? '50%' : '25%'}</button></div>)}
                            {saas.isEditMode ? (<input value={polje.label} onChange={(e) => updatePolje(index, 'label', e.target.value, 'polja_dnevnik')} className="w-full bg-theme-card text-amber-400 p-1 mb-1 rounded border border-amber-500/50 text-[8px] uppercase font-black text-center shrink-0" placeholder="Ostavite prazno za bez naslova" />) : (polje.label && <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1 shrink-0">{polje.label}</label>)}
                            <div className={`flex-1 w-full ${saas.isEditMode ? 'opacity-50 pointer-events-none' : ''}`}>{renderDnevnikPolje(polje)}</div>
                        </div>
                    );
                })}
                <button disabled={zastojNeispravan || vrijemeNeispravno} onClick={snimiZastojIliRad} className={`w-full py-4 bg-orange-600 text-white font-black rounded-xl text-[10px] uppercase shadow-lg hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed ${saas.isEditMode ? 'opacity-50 pointer-events-none col-span-1 sm:col-span-2 md:col-span-4' : 'col-span-1 sm:col-span-2 md:col-span-4 mt-2'}`}>➕ Dodaj Zapis u Dnevnik</button>
            </div>

            <div className="space-y-2 mt-4 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                {logovi.length === 0 && <p className="text-center text-slate-500 text-[10px] uppercase">Nema unesenih zastoja za danas.</p>}
                {logovi.map(l => (
                    <div key={l.id} className="flex flex-col sm:flex-row justify-between sm:items-center p-3 bg-theme-panel border border-theme-border rounded-xl gap-2">
                        <div>
                            <p className="text-[10px] text-slate-400 font-black"><span className="text-emerald-400">{l.vrijeme_od}</span> - {l.vrijeme_do ? <span className="text-amber-400">{l.vrijeme_do}</span> : <span className="text-slate-500">...</span>}</p>
                            <p className="text-theme-text text-xs font-bold mt-1">{l.napomena || 'Nema napomene'}</p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto">
                            {l.zastoj_min > 0 && <span className="text-red-400 text-xs font-black bg-red-900/30 px-2 py-1 rounded border border-red-500/30">Zastoj: {l.zastoj_min} min</span>}
                            <button onClick={() => obrisiLog(l.id)} className="text-red-500 font-black hover:bg-slate-700 p-2 rounded shrink-0 border border-red-500/30 sm:border-none flex items-center gap-1">✕ Obriši</button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function PilanaModule({ user, header, setHeader, onExit }) {

    useEffect(() => {
        const postaviMasinu = async () => {
            const { data } = await supabase.from('masine').select('naziv').ilike('dozvoljeni_moduli', '%Pilana%');
            const dozvoljene = data ? data.map(m => m.naziv) : [];
            const zadnja = localStorage.getItem('zadnja_masina_pilana');

            if (!header?.masina || !dozvoljene.includes(header.masina)) {
                const nova = (zadnja && dozvoljene.includes(zadnja)) ? zadnja : (dozvoljene[0] || 'PILANA 1');
                setHeader(prev => ({ ...prev, masina: nova }));
                localStorage.setItem('zadnja_masina_pilana', nova);
            } else if (header.masina && dozvoljene.includes(header.masina)) {
                localStorage.setItem('zadnja_masina_pilana', header.masina);
            }
        };
        postaviMasinu();
    }, [header?.masina]);

    const saas = useSaaS('pilana_izlaz', {
        boja_kartice: '', boja_slova: '', velicina_naslova: '16',
        naslov_skenera: 'SKENIRAJ ILI UPIŠI NOVI PAKET (Dimenzije u cm)',
        polja_radnici: [{ id: 'brentista', label: '👨‍🔧 BRENTISTA (IZ PROREZA)', span: 'col-span-1' }, { id: 'viljuskarista', label: '🚜 VILJUŠKARISTA', span: 'col-span-1' }],
        polja_dnevnik: [{ id: 'pocetak', label: 'POČETAK (SATI)', span: 'col-span-1' }, { id: 'kraj', label: 'ZAVRŠETAK (SATI)', span: 'col-span-1' }, { id: 'zastoj', label: 'ZASTOJ (MINUTA)', span: 'col-span-1' }, { id: 'napomena', label: 'NAPOMENA / RAZLOG', span: 'col-span-4' }]
    });

    const dragItem = useRef(null);
    const dragOverItem = useRef(null);
    const handleDragStart = (e, index, lista) => { dragItem.current = { index, lista }; };
    const handleDragEnter = (e, index) => { dragOverItem.current = index; };
    const handleDrop = (listaIme) => {
        if (!dragItem.current || dragOverItem.current === null || dragItem.current.lista !== listaIme) return;
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        const premjesteniItem = novaLista[dragItem.current.index];
        novaLista.splice(dragItem.current.index, 1);
        novaLista.splice(dragOverItem.current, 0, premjesteniItem);
        dragItem.current = null; dragOverItem.current = null;
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };
    const updatePolje = (index, key, val, listaIme) => {
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        novaLista[index][key] = val;
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };
    const toggleVelicinaPolja = (index, listaIme) => {
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        const trenutno = novaLista[index].span;
        novaLista[index].span = trenutno === 'col-span-1' ? 'col-span-2' : (trenutno === 'col-span-2' ? 'col-span-4' : 'col-span-1');
        saas.setUi({ ...saas.ui, [listaIme]: novaLista });
    };
    const spremiDimenzije = (e, index, listaIme) => {
        if (!saas.isEditMode) return;
        const w = e.currentTarget.style.width; const h = e.currentTarget.style.height;
        if (w || h) {
            const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
            const novaLista = [...aktuelnaLista];
            if (w) novaLista[index].customWidth = w;
            if (h) novaLista[index].customHeight = h;
            saas.setUi({ ...saas.ui, [listaIme]: novaLista });
        }
    };

    const [izlazScan, setIzlazScan] = useState('');
    const [izlazDropdownOpen, setIzlazDropdownOpen] = useState(false);
    const izlazSearchRef = useRef(null);
    const [radniNalog, setRadniNalog] = useState('');
    const [nalogPretraga, setNalogPretraga] = useState('');
    const [zapocetiNaloziIds, setZapocetiNaloziIds] = useState([]);
    const [izbaceniNaloziIds, setIzbaceniNaloziIds] = useState([]);
    const [prikaziSvePaketeOverride, setPrikaziSvePaketeOverride] = useState(false);
    const [rnStavke, setRnStavke] = useState([]);
    const [katalog, setKatalog] = useState([]);
    const [aktivniNalozi, setAktivniNalozi] = useState([]);

    const [aktivniPaketiInfo, setAktivniPaketiInfo] = useState([]);
    const [selectedIzlazId, setSelectedIzlazId] = useState('');
    const [izlazPackageItems, setIzlazPackageItems] = useState([]);
    const [activeEditItem, setActiveEditItem] = useState(null);
    const [updateMode, setUpdateMode] = useState('dodaj');
    const [paketModalOpen, setPaketModalOpen] = useState(false);
    const [paketRezim, setPaketRezim] = useState('RN'); // 'RN' | 'SLOBODNO'
    const [rucnoSlobodanPaket, setRucnoSlobodanPaket] = useState(false);
    const [prikaziStavkeUPaketu, setPrikaziStavkeUPaketu] = useState(false);
    const [zadnjaSnimljenaAkcija, setZadnjaSnimljenaAkcija] = useState(null);

    const [brentista, setBrentista] = useState('');
    const [viljuskarista, setViljuskarista] = useState('');

    const [radniciList, setRadniciList] = useState([]);
    const [dialog, setDialog] = useState({ isOpen: false });
    const prikaziDialog = (opcije) => setDialog({ isOpen: true, confirmText: 'POTVRDI', cancelText: 'ZATVORI', ...opcije });
    const zatvoriDialog = () => setDialog({ isOpen: false });

    const [form, setForm] = useState({ naziv: '', debljina: '', sirina: '', duzina: '', kolicina_ulaz: '', jm: 'kom', rn_jm: 'm3', rn_stavka_id: null, naruceno: 0 });
    const [isScanning, setIsScanning] = useState(false);
    const [scanTarget, setScanTarget] = useState('');
    const [dostupneOznake, setDostupneOznake] = useState([]);
    const [odabraneOznake, setOdabraneOznake] = useState([]);
    const timerRef = useRef(null);
    const kolicinaInputRef = useRef(null);
    const katalogRef = useRef(katalog);
    useEffect(() => { katalogRef.current = katalog; }, [katalog]);

    const selectedIzlazIdRef = useRef(selectedIzlazId);
    const radniNalogRef = useRef(radniNalog);
    useEffect(() => { selectedIzlazIdRef.current = selectedIzlazId; }, [selectedIzlazId]);
    useEffect(() => { radniNalogRef.current = radniNalog; }, [radniNalog]);

    const getZapocetiRnStorageKey = (masina) => `pilana_zapoceti_rn_${String(masina || 'DEFAULT').toUpperCase().trim()}`;
    const getIzbaceniRnStorageKey = (masina) => `pilana_izbaceni_rn_${String(masina || 'DEFAULT').toUpperCase().trim()}`;

    // Učitaj zapamćene započete radne naloge za aktivnu mašinu
    useEffect(() => {
        if (!header?.masina || typeof window === 'undefined') return;
        try {
            const saved = JSON.parse(localStorage.getItem(getZapocetiRnStorageKey(header.masina)) || '[]');
            const dismissed = JSON.parse(localStorage.getItem(getIzbaceniRnStorageKey(header.masina)) || '[]');
            setZapocetiNaloziIds(Array.isArray(saved) ? saved.filter(Boolean) : []);
            setIzbaceniNaloziIds(Array.isArray(dismissed) ? dismissed.filter(Boolean) : []);
        } catch {
            setZapocetiNaloziIds([]);
            setIzbaceniNaloziIds([]);
        }
    }, [header?.masina]);

    const spasiZapoceteNaloge = (noviIds, noviIzbaceni = null) => {
        const clean = [...new Set((noviIds || []).map(x => String(x || '').toUpperCase().trim()).filter(Boolean))];
        setZapocetiNaloziIds(clean);
        if (typeof window !== 'undefined' && header?.masina) {
            localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(clean));
        }
        if (noviIzbaceni !== null) {
            const cleanDismissed = [...new Set((noviIzbaceni || []).map(x => String(x || '').toUpperCase().trim()).filter(Boolean))];
            setIzbaceniNaloziIds(cleanDismissed);
            if (typeof window !== 'undefined' && header?.masina) {
                localStorage.setItem(getIzbaceniRnStorageKey(header.masina), JSON.stringify(cleanDismissed));
            }
        }
    };

    const dodajUZapoceteNaloge = (rnId) => {
        const cleanId = String(rnId || '').toUpperCase().trim();
        if (!cleanId || cleanId === 'SLOBODNA_ROBA') return;
        setZapocetiNaloziIds(prev => {
            const next = prev.includes(cleanId) ? prev : [...prev, cleanId];
            if (typeof window !== 'undefined' && header?.masina) {
                localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(next));
            }
            return next;
        });
        setIzbaceniNaloziIds(prev => {
            if (!prev.includes(cleanId)) return prev;
            const next = prev.filter(x => x !== cleanId);
            if (typeof window !== 'undefined' && header?.masina) {
                localStorage.setItem(getIzbaceniRnStorageKey(header.masina), JSON.stringify(next));
            }
            return next;
        });
    };

    const izbaciIzZapocetihNaloga = (rnId, e) => {
        if (e) e.stopPropagation();
        const cleanId = String(rnId || '').toUpperCase().trim();
        if (!cleanId) return;
        const nextZapoceti = zapocetiNaloziIds.filter(x => x !== cleanId);
        const nextIzbaceni = izbaceniNaloziIds.includes(cleanId) ? izbaceniNaloziIds : [...izbaceniNaloziIds, cleanId];
        spasiZapoceteNaloge(nextZapoceti, nextIzbaceni);
        if (String(radniNalog || '').toUpperCase() === cleanId) {
            setRadniNalog('');
            setRnStavke([]);
        }
    };

    const zapisiU_Log = async (akcija, detalji) => {
        await supabase.from('sistem_audit_log').insert([{
            korisnik: user?.ime_prezime || 'Nepoznat',
            akcija: akcija,
            detalji: detalji
        }]);
    };

    const emitRadniciUpdate = (brentistaIme, viljuskaristaIme) => {
        window.dispatchEvent(new CustomEvent('radnici_updated', {
            detail: { brentista: brentistaIme, viljuskarista: viljuskaristaIme }
        }));
    };

    useEffect(() => {
        supabase.from('radnici').select('ime_prezime').then(({ data }) => setRadniciList(data ? data.map(r => ({ naziv: r.ime_prezime })) : []));
        supabase.from('katalog_proizvoda').select('*').then(({ data }) => setKatalog(data || []));
        supabase.from('radni_nalozi').select('id, kupac_naziv, status, tip_naloga, stavke_jsonb, tehnologija_jsonb').neq('status', 'ZAVRŠENO').then(({ data }) => setAktivniNalozi(data || []));

        ucitajSveZapoocetePakete();

        const ucitajDezurneRadnike = async () => {
            if (!header?.masina) return;
            const masinaKojaReze = header.masina.replace('PILANA', 'BRENTA').trim();
            const { data } = await supabase.from('aktivni_radnici').select('radnik_ime, uloga').eq('masina_naziv', masinaKojaReze).is('vrijeme_odjave', null);
            let locBrentista = localStorage.getItem('zajednicki_brentista') || '';
            let locViljuskarista = localStorage.getItem('zajednicki_viljuskarista') || '';

            if (data && data.length > 0) {
                const b = data.find(r => r.uloga === 'brentista');
                const v = data.find(r => r.uloga === 'viljuskarista');
                if (b) { locBrentista = b.radnik_ime; localStorage.setItem('zajednicki_brentista', b.radnik_ime); }
                if (v) { locViljuskarista = v.radnik_ime; localStorage.setItem('zajednicki_viljuskarista', v.radnik_ime); }
            }

            setBrentista(locBrentista);
            setViljuskarista(locViljuskarista);
        };
        ucitajDezurneRadnike();

        const handleRadniciUpdate = (event) => {
            if (event.detail) {
                setBrentista(event.detail.brentista);
                setViljuskarista(event.detail.viljuskarista);
            } else {
                ucitajDezurneRadnike();
            }
        };
        window.addEventListener('radnici_updated', handleRadniciUpdate);

        const channel = supabase.channel(`pilana_live_sync_${Math.random()}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'paketi' }, (payload) => {
                if (selectedIzlazIdRef.current && payload.new?.paket_id === selectedIzlazIdRef.current) {
                    fetchIzlaz(selectedIzlazIdRef.current);
                }
                if (payload.new?.masina === header?.masina || payload.old?.masina === header?.masina) {
                    ucitajSveZapoocetePakete();
                }
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'radni_nalozi' }, (payload) => {
                if (radniNalogRef.current && payload.new?.id === radniNalogRef.current) {
                    handleNalogSelect(radniNalogRef.current);
                }
            })
            .subscribe();

        return () => {
            window.removeEventListener('radnici_updated', handleRadniciUpdate);
            supabase.removeChannel(channel);
        };

    }, [header?.masina]);

    const handleBrentistaChange = async (novoIme) => {
        const masinaKojaReze = header?.masina ? header.masina.replace('PILANA', 'BRENTA').trim() : 'BRENTA 1';
        await supabase.from('aktivni_radnici').update({ vrijeme_odjave: new Date().toISOString() }).eq('masina_naziv', masinaKojaReze).eq('uloga', 'brentista').is('vrijeme_odjave', null);
        if (novoIme) await supabase.from('aktivni_radnici').insert([{ radnik_ime: novoIme, masina_naziv: masinaKojaReze, vrijeme_prijave: new Date().toISOString(), uloga: 'brentista' }]);

        setBrentista(novoIme);
        localStorage.setItem('zajednicki_brentista', novoIme);
        emitRadniciUpdate(novoIme, viljuskarista);
    };

    const handleViljuskaristaChange = async (novoIme) => {
        const masinaKojaReze = header?.masina ? header.masina.replace('PILANA', 'BRENTA').trim() : 'BRENTA 1';
        await supabase.from('aktivni_radnici').update({ vrijeme_odjave: new Date().toISOString() }).eq('masina_naziv', masinaKojaReze).eq('uloga', 'viljuskarista').is('vrijeme_odjave', null);
        if (novoIme) await supabase.from('aktivni_radnici').insert([{ radnik_ime: novoIme, masina_naziv: masinaKojaReze, vrijeme_prijave: new Date().toISOString(), uloga: 'viljuskarista' }]);

        setViljuskarista(novoIme);
        localStorage.setItem('zajednicki_viljuskarista', novoIme);
        emitRadniciUpdate(brentista, novoIme);
    };

    const ucitajSveZapoocetePakete = async () => {
        if (!header?.masina) return;

        const { data: openRows, error } = await supabase.from('paketi')
            .select('paket_id')
            .is('closed_at', null)
            .eq('masina', header.masina);

        if (error) {
            console.error("Greška pri povlačenju paketa:", error);
            return;
        }

        const openIds = [...new Set((openRows || []).map(r => r.paket_id).filter(Boolean))];
        if (openIds.length > 0) {
            // Povuci SVE redove aktivnih paketa (uključujući vezu na Radni Nalog, stavku i planirano_m3)
            const { data: allRows } = await supabase.from('paketi')
                .select('id, paket_id, debljina, sirina, duzina, naziv_proizvoda, kolicina_ulaz, jm, kolicina_final, kolicina_m3, broj_veze, rn_id, stavka_id, planirano_m3, oznake, created_at')
                .in('paket_id', openIds)
                .order('created_at', { ascending: false });

            // Povuci vezane Radne Naloge i sve njihove proizvedene pakete za tačan prikaz "Naručeno / Još fali" direktno na pločici!
            const rnIds = [...new Set((allRows || [])
                .map(r => r.rn_id || (r.broj_veze && r.broj_veze !== 'SLOBODNA_ROBA' ? r.broj_veze : null))
                .filter(Boolean))];

            let rnMapa = {};
            let sviPaketiZaRn = [];
            if (rnIds.length > 0) {
                const [rnRes, pkRnRes] = await Promise.all([
                    supabase.from('radni_nalozi').select('id, kupac_naziv, tip_naloga, stavke_jsonb, tehnologija_jsonb').in('id', rnIds),
                    supabase.from('paketi').select('paket_id, broj_veze, rn_id, stavka_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_ulaz, jm, kolicina_final, masina').in('broj_veze', rnIds),
                ]);
                (rnRes.data || []).forEach(n => { rnMapa[n.id] = n; });
                sviPaketiZaRn = pkRnRes.data || [];
            }

            const byId = {};
            (allRows || []).forEach((curr) => {
                if (!byId[curr.paket_id]) byId[curr.paket_id] = [];
                byId[curr.paket_id].push(curr);
            });

            const list = Object.entries(byId).map(([pid, rows]) => {
                const first = rows[0] || {};
                const zbir = sumirajStavkePaketa(rows);
                const rnId = first.rn_id || (first.broj_veze && first.broj_veze !== 'SLOBODNA_ROBA' ? first.broj_veze : '');
                const nalog = rnId ? rnMapa[rnId] : null;

                // Izračunaj Naručeno, Napravljeno i Još fali za glavnu stavku ovog paketa
                let normaInfo = null;
                if (nalog && Array.isArray(nalog.stavke_jsonb)) {
                    const isFazni = nalog.tip_naloga === 'FAZNI';
                    const st = first.stavka_id
                        ? nalog.stavke_jsonb.find(s => s.id === first.stavka_id)
                        : nalog.stavke_jsonb.find(s => s.naziv === first.naziv_proizvoda);

                    if (st) {
                        const faza = isFazni
                            ? (nalog.tehnologija_jsonb?.[st.id] || []).find(f => f.masina?.toUpperCase() === header.masina?.toUpperCase())
                            : null;

                        const deb = parseFloat(first.debljina) || 0;
                        const sir = parseFloat(first.sirina) || 0;
                        const duz = parseFloat(first.duzina) || 0;
                        const vol1 = (deb > 0 && sir > 0 && duz > 0) ? (deb / 100) * (sir / 100) * (duz / 100) : 0;

                        let prikazJm = String(faza ? (faza.jm || 'kom') : (st.jm_unos || st.jm_obracun || 'm3')).toLowerCase();
                        let narucenoPrikaz = parseFloat(faza ? faza.kolicina : (st.kolicina_unos ?? st.kolicina_obracun ?? 0)) || 0;
                        let narucenoM3 = 0;

                        if (faza) {
                            const fJm = String(faza.jm || 'kom').toLowerCase();
                            const fKol = parseFloat(faza.kolicina || 0) || 0;
                            if (fJm === 'm3') narucenoM3 = fKol;
                            else if (fJm === 'kom') narucenoM3 = fKol * vol1;
                            else if (fJm === 'm2') narucenoM3 = fKol * (deb / 100);
                            else if (fJm === 'm1') narucenoM3 = fKol * (deb / 100) * (sir / 100);
                        } else {
                            const obrJm = String(st.jm_obracun || st.jm_unos || 'm3').toLowerCase();
                            const obrKol = parseFloat(st.kolicina_obracun ?? st.kolicina ?? 0) || 0;
                            if (obrJm === 'm3') narucenoM3 = obrKol;
                            else if (obrJm === 'kom') narucenoM3 = obrKol * vol1;
                            else if (obrJm === 'm2') narucenoM3 = obrKol * (deb / 100);
                            else if (obrJm === 'm1') narucenoM3 = obrKol * (deb / 100) * (sir / 100);
                            if (!narucenoPrikaz && narucenoM3 > 0) {
                                prikazJm = 'm3';
                                narucenoPrikaz = narucenoM3;
                            }
                        }

                        let relPk = sviPaketiZaRn.filter(p => (p.broj_veze === rnId || p.rn_id === rnId) && p.stavka_id === st.id);
                        if (isFazni) relPk = relPk.filter(p => p.masina?.toUpperCase() === header.masina?.toUpperCase());

                        const napravljenoM3 = relPk.reduce((s, p) => s + izracunajMjereRedaPaketa(p).m3, 0);
                        const napravljenoPrikaz = pretvoriM3UJedinicu(napravljenoM3, prikazJm, deb, sir, duz);
                        const faliM3 = narucenoM3 - napravljenoM3;
                        const faliPrikaz = narucenoPrikaz - napravljenoPrikaz;
                        const procenat = narucenoM3 > 0 ? Math.min(100, Math.round((napravljenoM3 / narucenoM3) * 100)) : 0;

                        normaInfo = {
                            rnId,
                            kupac: nalog.kupac_naziv || '',
                            prikazJm,
                            narucenoPrikaz,
                            narucenoM3,
                            napravljenoPrikaz,
                            napravljenoM3,
                            faliPrikaz,
                            faliM3,
                            imaViska: faliM3 < -0.001,
                            jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
                            procenat,
                        };
                    }
                } else if (parseFloat(first.planirano_m3 || 0) > 0) {
                    const narM3 = parseFloat(first.planirano_m3);
                    const napM3 = zbir.ukupnoM3;
                    const faliM3 = narM3 - napM3;
                    normaInfo = {
                        rnId: rnId || '',
                        kupac: '',
                        prikazJm: 'm3',
                        narucenoPrikaz: narM3,
                        narucenoM3: narM3,
                        napravljenoPrikaz: napM3,
                        napravljenoM3: napM3,
                        faliPrikaz: faliM3,
                        faliM3,
                        imaViska: faliM3 < -0.001,
                        jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
                        procenat: narM3 > 0 ? Math.min(100, Math.round((napM3 / narM3) * 100)) : 0,
                    };
                }

                return {
                    id: pid,
                    dimenzija: `${first.debljina}x${first.sirina}x${first.duzina} cm`,
                    proizvod: first.naziv_proizvoda,
                    m3: zbir.ukupnoM3,
                    stavke: zbir.brojStavki,
                    unesenoTekst: zbir.unesenoTekst,
                    jmGrupe: zbir.jmGrupe,
                    rnId,
                    kupac: nalog?.kupac_naziv || '',
                    normaInfo,
                    firstRow: first,
                    allRows: rows,
                };
            });

            setAktivniPaketiInfo(list.sort((a, b) => b.id.localeCompare(a.id)));

            // Automatski prikaži u "Započeti Radni Nalozi" sve naloge koji imaju trenutno otvorene pakete na ovoj mašini (osim ako ih je operater ručno izbacio sa table)
            if (rnIds.length > 0 && typeof window !== 'undefined') {
                let saved = [];
                let dismissed = [];
                try { saved = JSON.parse(localStorage.getItem(getZapocetiRnStorageKey(header.masina)) || '[]') || []; } catch {}
                try { dismissed = JSON.parse(localStorage.getItem(getIzbaceniRnStorageKey(header.masina)) || '[]') || []; } catch {}
                const dismissedSet = new Set(dismissed.map(x => String(x || '').toUpperCase().trim()));
                let merged = [...saved.map(x => String(x || '').toUpperCase().trim()).filter(Boolean)];
                let promjena = false;
                rnIds.forEach(rid => {
                    const cleanRid = String(rid || '').toUpperCase().trim();
                    if (cleanRid && !merged.includes(cleanRid) && !dismissedSet.has(cleanRid)) {
                        merged.push(cleanRid);
                        promjena = true;
                    }
                });
                if (promjena) {
                    setZapocetiNaloziIds(merged);
                    localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(merged));
                }
            }
        } else {
            setAktivniPaketiInfo([]);
        }
    };

    useEffect(() => {
        const fetchMasinaAtribute = async () => {
            if (!header?.masina) return;
            const { data } = await supabase.from('masine').select('atributi_paketa').eq('naziv', header.masina).maybeSingle();
            setDostupneOznake(data?.atributi_paketa || []); setOdabraneOznake([]);
        };
        fetchMasinaAtribute();
    }, [header?.masina]);

    const sinhronizujRadniNalog = async (rn_id, headerMasina) => {
        if (!rn_id) return;

        const { data: paketiRN } = await supabase.from('paketi').select('*').eq('broj_veze', rn_id);
        if (!paketiRN) return;

        const { data: nalog } = await supabase.from('radni_nalozi').select('stavke_jsonb, tip_naloga').eq('id', rn_id).maybeSingle();
        if (!nalog || !nalog.stavke_jsonb) return;

        const isFazni = nalog.tip_naloga === 'FAZNI';

        const noveStavke = nalog.stavke_jsonb.map(st => {
            const paketiStavke = paketiRN.filter(p => !p.je_nusproizvod && p.stavka_id === st.id);

            let izracunatoTotal = 0;
            let izracunatoFaza = 0;

            paketiStavke.forEach(p => {
                const mj = izracunajMjereRedaPaketa(p);
                const rnJm = (st.jm_obracun || st.jm_unos || st.jm || 'm3').toLowerCase();
                let napravljenoZaOvajPaket = 0;

                if (rnJm === 'm3') napravljenoZaOvajPaket = mj.m3;
                else if (rnJm === 'kom') napravljenoZaOvajPaket = mj.kom;
                else if (rnJm === 'm2') napravljenoZaOvajPaket = mj.m2;
                else if (rnJm === 'm1') napravljenoZaOvajPaket = mj.m1;

                izracunatoTotal += napravljenoZaOvajPaket;
                if (isFazni && p.masina?.toUpperCase() === headerMasina?.toUpperCase()) {
                    izracunatoFaza += napravljenoZaOvajPaket;
                }
            });

            if (isFazni) {
                return { ...st, napravljeno_po_fazama: { ...(st.napravljeno_po_fazama || {}), [headerMasina]: parseFloat(izracunatoFaza.toFixed(4)) } };
            } else {
                return { ...st, napravljeno: parseFloat(izracunatoTotal.toFixed(4)) };
            }
        });

        await supabase.from('radni_nalozi').update({ stavke_jsonb: noveStavke }).eq('id', rn_id);
    };

    const handleNalogSelect = async (val, { dodajUTablu = true } = {}) => {
        if (!val) {
            setRadniNalog('');
            setRnStavke([]);
            return [];
        }
        const rnKey = val.toUpperCase().trim();
        setRadniNalog(rnKey);
        setPrikaziSvePaketeOverride(false);
        setNalogPretraga('');
        if (dodajUTablu) dodajUZapoceteNaloge(rnKey);
        const { data: nalog } = await supabase.from('radni_nalozi').select('*').eq('id', rnKey).maybeSingle();

        if (nalog) {
            const { data: proizvedeniPaketi } = await supabase.from('paketi').select('paket_id, stavka_id, naziv_proizvoda, debljina, sirina, duzina, jm, kolicina_ulaz, kolicina_final, masina, je_nusproizvod, closed_at').eq('broj_veze', rnKey);

            const ucitaneStavke = nalog.stavke_jsonb || nalog.stavke || [];
            const tehnologija = nalog.tehnologija_jsonb || {};
            const isFazni = nalog.tip_naloga === 'FAZNI';
            let mapiraneStavke = [];
            const aktuelniKatalog = katalogRef.current?.length > 0 ? katalogRef.current : katalog;

            if (ucitaneStavke.length > 0) {
                ucitaneStavke.forEach(s => {
                    const katItem = aktuelniKatalog.find(k => k.sifra === s.sifra) || {};
                    let dimenzijeStr = s.dimenzije || s.dimenzija || s.naziv || '';

                    let naruceno = parseFloat(s.kolicina_obracun || s.kolicina || 0);
                    let jm = (s.jm_obracun || s.jm_unos || 'm3').toLowerCase();
                    let jmUnos = (s.jm_unos || jm).toLowerCase();
                    let narucenoUnos = parseFloat(s.kolicina_unos ?? naruceno ?? 0) || 0;
                    let oznake = []; let skica = null;

                    if (isFazni) {
                        const fazaZaOvuMasinu = (tehnologija[s.id] || []).find(f => f.masina?.toUpperCase() === header.masina?.toUpperCase());
                        if (!fazaZaOvuMasinu) return;
                        dimenzijeStr = fazaZaOvuMasinu.dimenzija || dimenzijeStr;
                        naruceno = parseFloat(fazaZaOvuMasinu.kolicina || 0);
                        jm = (fazaZaOvuMasinu.jm || jm).toLowerCase();
                        jmUnos = jm;
                        narucenoUnos = naruceno;
                        oznake = fazaZaOvuMasinu.oznake || [];
                        skica = fazaZaOvuMasinu.skica_url || fazaZaOvuMasinu.dokument_url || s.skica_url || s.dokument_url;
                    } else {
                        skica = s.skica_url || s.dokument_url;
                    }

                    let v = 0, sir = 0, d = 0;
                    const dimRegex = dimenzijeStr.match(/(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)/);
                    if (dimRegex) {
                        v = parseFloat(dimRegex[1].replace(',', '.'));
                        sir = parseFloat(dimRegex[2].replace(',', '.'));
                        d = parseFloat(dimRegex[3].replace(',', '.'));
                    } else {
                        v = parseFloat(katItem.visina) || 0;
                        sir = parseFloat(katItem.sirina) || 0;
                        d = parseFloat(katItem.duzina) || 0;
                    }

                    let ispisDimenzije = (v > 0 && sir > 0 && d > 0) ? `${v}x${sir}x${d}` : 'Nema u katalogu';
                    const vol1kom = (v > 0 && sir > 0 && d > 0) ? (v / 100) * (sir / 100) * (d / 100) : 0;

                    let narucenoM3 = 0, narucenoKom = 0;
                    if (jm === 'm3') { narucenoM3 = naruceno; narucenoKom = vol1kom > 0 ? Math.ceil(naruceno / vol1kom) : 0; }
                    else if (jm === 'kom') { narucenoKom = naruceno; narucenoM3 = naruceno * vol1kom; }
                    else if (jm === 'm2') { narucenoKom = (sir / 100 && d / 100) ? Math.ceil(naruceno / ((sir / 100) * (d / 100))) : 0; narucenoM3 = v > 0 ? naruceno * (v / 100) : narucenoKom * vol1kom; }
                    else if (jm === 'm1') { narucenoKom = (d / 100) ? Math.ceil(naruceno / (d / 100)) : 0; narucenoM3 = (v > 0 && sir > 0) ? naruceno * (v / 100) * (sir / 100) : narucenoKom * vol1kom; }

                    if (!narucenoUnos && narucenoM3 > 0) {
                        narucenoUnos = pretvoriM3UJedinicu(narucenoM3, jmUnos, v, sir, d);
                    }

                    let relPaketi = proizvedeniPaketi || [];
                    if (isFazni) relPaketi = relPaketi.filter(p => p.masina?.toUpperCase() === header.masina?.toUpperCase());
                    relPaketi = relPaketi.filter(p => !p.je_nusproizvod && p.stavka_id === s.id);

                    const napravljenoM3 = relPaketi.reduce((sum, p) => sum + izracunajMjereRedaPaketa(p).m3, 0);
                    const napravljenoKom = Math.round(relPaketi.reduce((sum, p) => sum + izracunajMjereRedaPaketa(p).kom, 0));
                    const napravljenoUnos = pretvoriM3UJedinicu(napravljenoM3, jmUnos, v, sir, d);
                    const paketiIds = [...new Set(relPaketi.map(p => p.paket_id).filter(Boolean))];
                    const otvoreniPaketiIds = [...new Set(
                        relPaketi
                            .filter(p => !p.closed_at && (!p.masina || !header?.masina || p.masina.toUpperCase() === header.masina.toUpperCase()))
                            .map(p => p.paket_id)
                            .filter(Boolean)
                    )];
                    const zatvoreniPaketiIds = paketiIds.filter(pid => !otvoreniPaketiIds.includes(pid));

                    mapiraneStavke.push({
                        id: s.id, sifra_proizvoda: s.sifra, naziv_proizvoda: s.naziv, jm: jm,
                        jmUnos, narucenoUnos, napravljenoUnos,
                        debljinaNum: v, sirinaNum: sir, duzinaNum: d,
                        narucenoM3, narucenoKom, napravljenoM3, napravljenoKom, paketiIds, otvoreniPaketiIds, zatvoreniPaketiIds,
                        kupac_naziv: nalog.kupac_naziv || '',
                        dimenzije: ispisDimenzije, vol1kom: vol1kom, predlozene_oznake: oznake, isFazni: isFazni, skica_url: skica
                    });
                });
                if (mapiraneStavke.length === 0 && isFazni) prikaziDialog({ tip: 'upozorenje', naslov: 'Nema Faza', poruka: `Ovaj nalog ne sadrži stavke predviđene za mašinu: ${header.masina}`, onCancel: zatvoriDialog });
                setRnStavke(mapiraneStavke);
                return mapiraneStavke;
            } else { prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: `Nalog ${val} nema stavki!`, onCancel: zatvoriDialog }); setRnStavke([]); return []; }
        } else { prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: `Nalog ${val} ne postoji!`, onCancel: zatvoriDialog }); setRnStavke([]); return []; }
    };

    // Pomoćna provjera da li proizvod + dimenzija (Deb x Šir x Duž) pripada nekoj stavci aktivnog Radnog Naloga
    const pronadjiStavkuNalogaZaDimenziju = (listaStavki, { sifra = '', naziv = '', deb = '', sir = '', duz = '' } = {}) => {
        if (!Array.isArray(listaStavki) || listaStavki.length === 0) return null;
        const v = parseFloat(deb) || 0;
        const s = parseFloat(sir) || 0;
        const d = parseFloat(duz) || 0;
        const normNaziv = String(naziv || '').trim().toUpperCase();
        const normSifra = String(sifra || '').trim();

        return listaStavki.find(rs => {
            const nazivOk = (normSifra && String(rs.sifra_proizvoda || '').trim() === normSifra) ||
                (normNaziv && String(rs.naziv_proizvoda || '').trim().toUpperCase() === normNaziv);
            const imaRnDim = rs.debljinaNum > 0 && rs.sirinaNum > 0 && rs.duzinaNum > 0;
            if (imaRnDim && v > 0 && s > 0 && d > 0) {
                const dimOk = Math.abs(rs.debljinaNum - v) < 0.02 && Math.abs(rs.sirinaNum - s) < 0.02 && Math.abs(rs.duzinaNum - d) < 0.05;
                if (!dimOk) return false;
                return nazivOk || !normNaziv;
            }
            return nazivOk && !imaRnDim;
        }) || null;
    };

    const handleStavkaSelect = async (stavka, overrideItems = null) => {
        let deb = '', sir = '', duz = '';
        if (stavka.dimenzije && stavka.dimenzije !== 'Nema u katalogu') {
            const parts = stavka.dimenzije.split(/x|\*/i);
            if (parts.length >= 3) { deb = parts[0].trim(); sir = parts[1].trim(); duz = parts[2].trim(); }
        }

        const aktuelneStavkePaketa = Array.isArray(overrideItems) ? overrideItems : (izlazPackageItems || []);

        const paketJeVecSlobodan = aktuelneStavkePaketa.length > 0 && (
            !aktuelneStavkePaketa[0]?.rn_id && (!aktuelneStavkePaketa[0]?.broj_veze || aktuelneStavkePaketa[0]?.broj_veze === 'SLOBODNA_ROBA')
        );

        // Provjeri postoji li već stavka u otvorenom paketu za ovu stavku naloga -> ako postoji, automatski aktiviraj Dodaj/Oduzmi!
        const postojecaUPaketu = !paketJeVecSlobodan && aktuelneStavkePaketa.find(it =>
            (it.stavka_id && it.stavka_id === stavka.id) ||
            (it.naziv_proizvoda === stavka.naziv_proizvoda && String(it.debljina) === deb && String(it.sirina) === sir && String(it.duzina) === duz)
        );

        if (postojecaUPaketu) {
            setPaketRezim('RN');
            setRucnoSlobodanPaket(false);
            setPaketModalOpen(true);
            setPrikaziStavkeUPaketu(false);
            aktivirajStavkuZaDodajOduzmi(postojecaUPaketu, rnStavke, 'dodaj');
            return;
        }

        if (!paketJeVecSlobodan) {
            setPaketRezim('RN');
            setRucnoSlobodanPaket(false);
        }
        setActiveEditItem(null);
        setUpdateMode('dodaj');
        setForm({
            ...form,
            naziv: stavka.naziv_proizvoda, debljina: deb, sirina: sir, duzina: duz,
            jm: stavka.jmUnos || 'kom',
            rn_jm: stavka.jm,
            rn_stavka_id: paketJeVecSlobodan ? null : stavka.id,
            kolicina_ulaz: '',
            naruceno: paketJeVecSlobodan ? 0 : parseFloat(stavka.narucenoM3 || 0).toFixed(4)
        });
        if (stavka.predlozene_oznake && stavka.predlozene_oznake.length > 0) setOdabraneOznake(stavka.predlozene_oznake); else setOdabraneOznake([]);
        setPaketModalOpen(true);
        setPrikaziStavkeUPaketu(false);
        setTimeout(() => kolicinaInputRef.current?.focus(), 140);
    };

    // Vraća listu trenutno otvorenih (nezaključenih) paketa na ovoj mašini za konkretnu stavku radnog naloga
    const dohvatiOtvorenePaketeStavke = (stavka) => {
        if (!stavka) return [];
        const rnUpper = String(radniNalog || '').toUpperCase().trim();
        const aktivniSet = new Set((aktivniPaketiInfo || []).map(p => String(p.id || '').toUpperCase().trim()).filter(Boolean));

        const izAktivnih = (aktivniPaketiInfo || []).filter(p => {
            if (String(p.rnId || '').toUpperCase().trim() !== rnUpper) return false;
            const redovi = Array.isArray(p.allRows) && p.allRows.length > 0 ? p.allRows : (p.firstRow ? [p.firstRow] : []);
            return redovi.some(r => {
                if (r.stavka_id && stavka.id) return r.stavka_id === stavka.id;
                const dimOk = stavka.debljinaNum > 0 && stavka.sirinaNum > 0 && stavka.duzinaNum > 0
                    ? (Math.abs((parseFloat(r.debljina) || 0) - stavka.debljinaNum) < 0.02 &&
                       Math.abs((parseFloat(r.sirina) || 0) - stavka.sirinaNum) < 0.02 &&
                       Math.abs((parseFloat(r.duzina) || 0) - stavka.duzinaNum) < 0.05)
                    : true;
                return String(r.naziv_proizvoda || '').trim().toUpperCase() === String(stavka.naziv_proizvoda || '').trim().toUpperCase() && dimOk;
            });
        }).map(p => p.id);

        const rez = [...izAktivnih];
        (stavka.otvoreniPaketiIds || []).forEach(pid => {
            const norm = String(pid || '').toUpperCase().trim();
            if (!norm) return;
            if ((aktivniPaketiInfo.length === 0 || aktivniSet.has(norm)) && !rez.some(x => String(x).toUpperCase().trim() === norm)) {
                rez.push(pid);
            }
        });
        return rez;
    };

    // Klik na karticu proizvoda u "Stavke na nalogu":
    // 1) Ako stavka VEĆ ima otvoren (započet) paket -> direktno otvara taj paket u Fokus Prozoru (Dodaj/Oduzmi)!
    // 2) Ako nema otvoren paket (ili je kliknuto "+ Novi paket") -> otvara direktan unos broja novog paketa i odmah učitava stavku u Fokus Prozor!
    const klikNaStavkuNaloga = async (stavka, { forsirajNoviPaket = false, ciljniPaketId = null } = {}) => {
        if (!stavka) return;
        const otvoreniZaStavku = dohvatiOtvorenePaketeStavke(stavka);

        if (!forsirajNoviPaket && (ciljniPaketId || otvoreniZaStavku.length > 0)) {
            const pid = String(ciljniPaketId || otvoreniZaStavku[0]).toUpperCase().trim();
            setIzlazDropdownOpen(false);
            setSelectedIzlazId(pid);
            setZadnjaSnimljenaAkcija(null);
            setPrikaziStavkeUPaketu(false);
            setPaketModalOpen(true);

            const { data } = await supabase.from('paketi').select('*').eq('paket_id', pid).order('created_at', { ascending: false });
            const rows = data || [];
            setIzlazPackageItems(rows);

            if (rows.length > 0) {
                setPaketRezim('RN');
                setRucnoSlobodanPaket(false);
                const ciljniRed = rows.find(r =>
                    (r.stavka_id && r.stavka_id === stavka.id) ||
                    (String(r.naziv_proizvoda || '').trim().toUpperCase() === String(stavka.naziv_proizvoda || '').trim().toUpperCase() &&
                     (stavka.debljinaNum <= 0 || Math.abs((parseFloat(r.debljina) || 0) - stavka.debljinaNum) < 0.02))
                ) || rows[0];
                aktivirajStavkuZaDodajOduzmi(ciljniRed, rnStavke, 'dodaj', true);
            } else {
                await handleStavkaSelect(stavka, []);
            }
            return;
        }

        // Ako je desno već otvoren potpuno nov/prazan paket i korisnik nije tražio forsirani drugi paket, direktno ga popuni ovom stavkom
        if (!forsirajNoviPaket && selectedIzlazId && izlazPackageItems.length === 0) {
            await handleStavkaSelect(stavka, []);
            return;
        }

        const dimOpis = stavka.dimenzije && stavka.dimenzije !== 'Nema u katalogu' ? `${stavka.dimenzije} cm — ` : '';
        prikaziDialog({
            tip: 'pitanje',
            naslov: 'Novi paket za stavku naloga',
            poruka: `Upišite ili skenirajte broj NOVOG paketa za:\n${dimOpis}${stavka.naziv_proizvoda}${radniNalog ? `\n(Radni nalog: ${radniNalog})` : ''}`,
            requireInput: true,
            inputPlaceholder: 'Npr. 00195...',
            confirmText: '🚀 OTVORI PAKET',
            cancelText: '✕ ODUSTANI',
            onConfirm: async (uneseniBroj) => {
                const noviPid = String(uneseniBroj || '').toUpperCase().trim();
                if (!noviPid) return;
                zatvoriDialog();
                setIzlazDropdownOpen(false);
                setSelectedIzlazId(noviPid);
                setZadnjaSnimljenaAkcija(null);
                setPrikaziStavkeUPaketu(false);
                setIzlazScan('');

                const { data: postRedovi } = await supabase.from('paketi').select('*').eq('paket_id', noviPid).order('created_at', { ascending: false });
                const rows = postRedovi || [];
                setIzlazPackageItems(rows);
                await handleStavkaSelect(stavka, rows);
            },
            onCancel: zatvoriDialog,
        });
    };

    // Popunjava formu i otvara "+ Dodaj / - Oduzmi" mod za odabranu stavku otvorenog paketa
    const aktivirajStavkuZaDodajOduzmi = (item, svjezeRnStavke = null, mod = 'dodaj', fokusiraj = true) => {
        if (!item) return;
        const itemRn = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : '');
        const jeSlobodanItem = !itemRn;
        const listaStavki = jeSlobodanItem ? [] : (svjezeRnStavke || rnStavke);
        const povezanaStavka = !jeSlobodanItem && (item.stavka_id
            ? listaStavki.find(rs => rs.id === item.stavka_id)
            : listaStavki.find(rs => rs.naziv_proizvoda === item.naziv_proizvoda && (rs.dimenzije || '') === `${item.debljina}x${item.sirina}x${item.duzina}`));

        setPaketRezim(jeSlobodanItem ? 'SLOBODNO' : 'RN');
        setRucnoSlobodanPaket(jeSlobodanItem);

        const defaultJm = String(item.jm || povezanaStavka?.jmUnos || 'kom').toLowerCase();
        setActiveEditItem(item);
        setUpdateMode(mod);
        setForm(prev => ({
            ...prev,
            naziv: item.naziv_proizvoda || '',
            debljina: item.debljina ?? '',
            sirina: item.sirina ?? '',
            duzina: item.duzina ?? '',
            jm: ['kom', 'm3', 'm2', 'm1'].includes(defaultJm) ? defaultJm : 'kom',
            rn_jm: povezanaStavka?.jm || prev.rn_jm || 'm3',
            rn_stavka_id: jeSlobodanItem ? null : (item.stavka_id || povezanaStavka?.id || null),
            naruceno: jeSlobodanItem ? 0 : (povezanaStavka ? parseFloat(povezanaStavka.narucenoM3 || 0).toFixed(4) : (item.planirano_m3 ?? 0)),
            kolicina_ulaz: '',
        }));
        setOdabraneOznake(Array.isArray(item.oznake) ? item.oznake : []);

        if (fokusiraj) {
            setTimeout(() => {
                kolicinaInputRef.current?.focus();
            }, 120);
        }
    };

    const fetchIzlaz = async (pid, { autoSelectEdit = false, keepEditItemId = null, fokusiraj = false } = {}) => {
        const { data } = await supabase.from('paketi').select('*').eq('paket_id', pid).order('created_at', { ascending: false });
        const rows = data || [];
        setIzlazPackageItems(rows);

        if (rows.length > 0) {
            const rnVeza = rows[0].rn_id || (rows[0].broj_veze && rows[0].broj_veze !== 'SLOBODNA_ROBA' ? rows[0].broj_veze : '');
            let ucitaneRnStavke = rnStavke;

            if (rnVeza) {
                setPaketRezim('RN');
                setRucnoSlobodanPaket(false);
                if (rnVeza.toUpperCase() !== String(radniNalogRef.current || '').toUpperCase()) {
                    ucitaneRnStavke = await handleNalogSelect(rnVeza);
                }
            } else {
                // Otvoren je SLOBODAN paket (Bez radnog naloga): zadrži izabrani radni nalog u pozadini na tabli, ali zaključaj ovaj paket u SLOBODNO da se nikada ne pomiješa s nalogom!
                setPaketRezim('SLOBODNO');
                setRucnoSlobodanPaket(true);
                ucitaneRnStavke = [];
            }

            if (keepEditItemId) {
                const azurirana = rows.find(r => r.id === keepEditItemId) || rows[0];
                aktivirajStavkuZaDodajOduzmi(azurirana, ucitaneRnStavke, 'dodaj', false);
            } else if (autoSelectEdit) {
                aktivirajStavkuZaDodajOduzmi(rows[0], ucitaneRnStavke, 'dodaj', fokusiraj);
            }
        } else {
            // Novokreirani (prazan) paket -> podrazumijevano prati aktivni nalog (ako postoji), ali operater jednim klikom ili izborom druge dimenzije može raditi Bez radnog naloga!
            setForm({ naziv: '', debljina: '', sirina: '', duzina: '', kolicina_ulaz: '', jm: 'kom', rn_jm: 'm3', rn_stavka_id: null, naruceno: 0 });
            setOdabraneOznake([]);
            setActiveEditItem(null);
            setUpdateMode('dodaj');
            setPaketRezim(radniNalogRef.current ? 'RN' : 'SLOBODNO');
            setRucnoSlobodanPaket(!radniNalogRef.current);
        }
    };

    useEffect(() => {
        const onOut = (e) => {
            if (izlazSearchRef.current && !izlazSearchRef.current.contains(e.target)) {
                setIzlazDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', onOut);
        return () => document.removeEventListener('mousedown', onOut);
    }, []);

    // Detalji pločica "Započeti Radni Nalozi na mašini"
    const zapocetiNaloziDetalji = useMemo(() => {
        return zapocetiNaloziIds.map(rnId => {
            const meta = aktivniNalozi.find(n => String(n.id || '').toUpperCase() === rnId) || {};
            const paketiZaNalog = aktivniPaketiInfo.filter(p => String(p.rnId || '').toUpperCase() === rnId);
            const otvorenoM3 = paketiZaNalog.reduce((s, p) => s + (parseFloat(p.m3) || 0), 0);
            const kupac = meta.kupac_naziv || paketiZaNalog[0]?.kupac || '';
            const stavkeBroj = Array.isArray(meta.stavke_jsonb) ? meta.stavke_jsonb.length : 0;
            return {
                id: rnId,
                kupac,
                tip: meta.tip_naloga || 'OBIČNI',
                otvoreniPaketi: paketiZaNalog.length,
                otvorenoM3,
                stavkeBroj,
            };
        });
    }, [zapocetiNaloziIds, aktivniNalozi, aktivniPaketiInfo]);

    // Filtriranje pločica započetih paketa: kad je kliknut određeni Radni Nalog, prikaži pakete OD TOG NALOGA + pakete BEZ RADNOG NALOGA
    const prikazaniZapocetiPaketi = useMemo(() => {
        if (!radniNalog || prikaziSvePaketeOverride) return aktivniPaketiInfo;
        const rnUpper = String(radniNalog).toUpperCase().trim();
        return aktivniPaketiInfo.filter(p => !p.rnId || p.rnId === 'SLOBODNA_ROBA' || String(p.rnId).toUpperCase().trim() === rnUpper);
    }, [aktivniPaketiInfo, radniNalog, prikaziSvePaketeOverride]);

    const skriveniPaketiDrugihNalogaBroj = Math.max(0, aktivniPaketiInfo.length - prikazaniZapocetiPaketi.length);

    const filtriraniZapocetiPilana = useMemo(() => {
        const bazaLista = prikazaniZapocetiPaketi;
        const q = normalizujZaPretragu(izlazScan);
        const tokeni = q ? q.split(/\s+/).filter(Boolean) : [];
        if (tokeni.length === 0) return bazaLista;
        return aktivniPaketiInfo.filter((p) => {
            const hay = normalizujZaPretragu(`${p.id || ''} ${p.proizvod || ''} ${p.dimenzija || ''} ${p.unesenoTekst || ''} ${p.rnId || ''}`);
            return tokeni.every((t) => hay.includes(t));
        });
    }, [prikazaniZapocetiPaketi, aktivniPaketiInfo, izlazScan]);

    useEffect(() => {
        if (!paketModalOpen) return;
        const onKey = (e) => {
            if (e.key === 'Escape' && !dialog.isOpen && !isScanning) {
                setPaketModalOpen(false);
            }
        };
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener('keydown', onKey);
        };
    }, [paketModalOpen, dialog.isOpen, isScanning]);

    const processIzlaz = async (val) => {
        const id = val.toUpperCase().trim();
        if (!id) return;
        setIzlazDropdownOpen(false);
        setSelectedIzlazId(id);
        setZadnjaSnimljenaAkcija(null);
        setPrikaziStavkeUPaketu(false);
        setPaketModalOpen(true);
        const postojiZapocet = aktivniPaketiInfo.some(p => p.id.toUpperCase() === id);
        fetchIzlaz(id, { autoSelectEdit: postojiZapocet, fokusiraj: true });
        setIzlazScan('');
    };

    const handleIzlazInput = (val, isEnter = false) => {
        setIzlazScan(val);
        setIzlazDropdownOpen(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        if (!val) return;
        if (isEnter) processIzlaz(val);
    };

    const toggleOznaka = (o) => { setOdabraneOznake(prev => prev.includes(o) ? prev.filter(x => x !== o) : [...prev, o]); };

    const livePreracunM3 = useMemo(() => {
        if (!form.kolicina_ulaz || isNaN(form.kolicina_ulaz)) return 0;
        const v = parseFloat(form.debljina) || 1;
        const s = parseFloat(form.sirina) || 1;
        const d = parseFloat(form.duzina) || 1;
        const unosKol = parseFloat(form.kolicina_ulaz);

        let komada = unosKol;
        if (form.jm === 'm3') komada = unosKol / ((v / 100) * (s / 100) * (d / 100));
        else if (form.jm === 'm2') komada = unosKol / ((s / 100) * (d / 100));
        else if (form.jm === 'm1') komada = unosKol / (d / 100);

        return (komada * (v / 100) * (s / 100) * (d / 100)).toFixed(3);
    }, [form.kolicina_ulaz, form.jm, form.debljina, form.sirina, form.duzina]);

    const trenutniPaketZbir = useMemo(() => sumirajStavkePaketa(izlazPackageItems), [izlazPackageItems]);

    // Pronađi aktivnu stavku Radnog Naloga za trenutnu formu / odabrani paket (za prikaz Naručeno / Napravljeno / Još fali)
    // Ako je odabran režim "SLOBODNO" (Bez radnog naloga), NIKADA ne prikazuj niti veži normu radnog naloga!
    const aktivnaNormaStavke = useMemo(() => {
        if (paketRezim === 'SLOBODNO' || !radniNalog) return null;
        const uNovojDrugojDimenziji = !activeEditItem && izlazPackageItems.length > 0 && !form.rn_stavka_id && !form.naziv;
        if (uNovojDrugojDimenziji) return null;
        const stId = form.rn_stavka_id || activeEditItem?.stavka_id || (activeEditItem ? izlazPackageItems[0]?.stavka_id : null) || null;
        let rnSt = stId ? rnStavke.find(s => s.id === stId) : null;
        if (!rnSt && rnStavke.length > 0 && (form.naziv || activeEditItem?.naziv_proizvoda)) {
            rnSt = pronadjiStavkuNalogaZaDimenziju(rnStavke, {
                naziv: form.naziv || activeEditItem?.naziv_proizvoda,
                deb: form.debljina || activeEditItem?.debljina,
                sir: form.sirina || activeEditItem?.sirina,
                duz: form.duzina || activeEditItem?.duzina,
            });
        }

        const deb = parseFloat(form.debljina || activeEditItem?.debljina || 0);
        const sir = parseFloat(form.sirina || activeEditItem?.sirina || 0);
        const duz = parseFloat(form.duzina || activeEditItem?.duzina || 0);

        if (rnSt) {
            const prikazJm = rnSt.jmUnos || rnSt.jm || 'm3';
            const narM3 = parseFloat(rnSt.narucenoM3 || 0);
            const napM3 = parseFloat(rnSt.napravljenoM3 || 0);
            const faliM3 = narM3 - napM3;

            const narPrikaz = parseFloat(rnSt.narucenoUnos || pretvoriM3UJedinicu(narM3, prikazJm, deb, sir, duz));
            const napPrikaz = pretvoriM3UJedinicu(napM3, prikazJm, deb, sir, duz);
            const faliPrikaz = narPrikaz - napPrikaz;

            const unosM3 = parseFloat(livePreracunM3 || 0) || 0;
            const deltaM3 = unosM3 > 0 ? ((activeEditItem && updateMode === 'oduzmi') ? -unosM3 : unosM3) : 0;
            const poslijeNapM3 = Math.max(0, napM3 + deltaM3);
            const poslijeFaliM3 = narM3 - poslijeNapM3;
            const poslijeFaliPrikaz = narPrikaz - pretvoriM3UJedinicu(poslijeNapM3, prikazJm, deb, sir, duz);

            return {
                izvor: 'RN',
                rnId: radniNalog,
                kupac: rnSt.kupac_naziv || '',
                sifra: rnSt.sifra_proizvoda || '',
                naziv: rnSt.naziv_proizvoda || '',
                prikazJm,
                narucenoPrikaz: narPrikaz,
                narucenoM3: narM3,
                narucenoKom: rnSt.narucenoKom || 0,
                napravljenoPrikaz: napPrikaz,
                napravljenoM3: napM3,
                napravljenoKom: rnSt.napravljenoKom || 0,
                faliPrikaz,
                faliM3,
                faliKom: (rnSt.narucenoKom || 0) - (rnSt.napravljenoKom || 0),
                imaViska: faliM3 < -0.001,
                jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
                procenat: narM3 > 0 ? Math.min(100, Math.round((napM3 / narM3) * 100)) : 0,
                imaLiveUnos: unosM3 > 0,
                poslijeFaliM3,
                poslijeFaliPrikaz,
            };
        }

        const planM3 = parseFloat(form.naruceno || activeEditItem?.planirano_m3 || izlazPackageItems[0]?.planirano_m3 || 0);
        if (planM3 > 0) {
            const napM3 = trenutniPaketZbir.ukupnoM3;
            const faliM3 = planM3 - napM3;
            const unosM3 = parseFloat(livePreracunM3 || 0) || 0;
            const deltaM3 = unosM3 > 0 ? ((activeEditItem && updateMode === 'oduzmi') ? -unosM3 : unosM3) : 0;
            const poslijeFaliM3 = planM3 - Math.max(0, napM3 + deltaM3);

            return {
                izvor: 'PLAN',
                rnId: radniNalog || activeEditItem?.broj_veze || '',
                kupac: '',
                sifra: '',
                naziv: form.naziv || activeEditItem?.naziv_proizvoda || '',
                prikazJm: 'm3',
                narucenoPrikaz: planM3,
                narucenoM3: planM3,
                narucenoKom: 0,
                napravljenoPrikaz: napM3,
                napravljenoM3: napM3,
                napravljenoKom: 0,
                faliPrikaz: faliM3,
                faliM3,
                faliKom: 0,
                imaViska: faliM3 < -0.001,
                jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
                procenat: planM3 > 0 ? Math.min(100, Math.round((napM3 / planM3) * 100)) : 0,
                imaLiveUnos: unosM3 > 0,
                poslijeFaliM3,
                poslijeFaliPrikaz: poslijeFaliM3,
            };
        }
        return null;
    }, [paketRezim, form.rn_stavka_id, form.naziv, form.debljina, form.sirina, form.duzina, form.naruceno, activeEditItem, izlazPackageItems, rnStavke, radniNalog, trenutniPaketZbir.ukupnoM3, livePreracunM3, updateMode]);

    const save = async () => {
        if (!brentista) return prikaziDialog({ tip: 'greska', naslov: 'Blokada', poruka: "ZABRANJENO: Molimo odaberite Brentistu prije snimanja paketa!", onCancel: zatvoriDialog });
        if (!selectedIzlazId) return prikaziDialog({ tip: 'upozorenje', naslov: 'Fali Paket', poruka: "Prvo skenirajte ili unesite ID za IZLAZNI PAKET!", onCancel: zatvoriDialog });
        if (!form.kolicina_ulaz) return prikaziDialog({ tip: 'upozorenje', naslov: 'Fali Količina', poruka: "Unesite količinu prije snimanja!", onCancel: zatvoriDialog });
        if (!form.kolicina_ulaz || parseFloat(form.kolicina_ulaz) <= 0) {
            return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravna Količina', poruka: "Količina mora biti veća od nule (0)! Negativne i nulte vrijednosti nisu dozvoljene.", onCancel: zatvoriDialog });
        }
        if (!form.debljina || parseFloat(form.debljina) <= 0 || !form.sirina || parseFloat(form.sirina) <= 0 || !form.duzina || parseFloat(form.duzina) <= 0) {
            return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravne Dimenzije', poruka: "Sve dimenzije (Debljina, Širina i Dužina u cm) moraju biti veće od nule!", onCancel: zatvoriDialog });
        }

        const v = parseFloat(form.debljina) || 1; const s = parseFloat(form.sirina) || 1; const d = parseFloat(form.duzina) || 1;
        const unosKol = parseFloat(form.kolicina_ulaz);
        const vol1Kom = (v / 100) * (s / 100) * (d / 100);
        let komada = unosKol;
        if (form.jm === 'm3') komada = vol1Kom > 0 ? unosKol / vol1Kom : 0;
        else if (form.jm === 'm2') komada = unosKol / ((s / 100) * (d / 100));
        else if (form.jm === 'm1') komada = unosKol / (d / 100);
        // Čuvaj punu preciznost do 6 decimala (ne zaokružuj pojedinačne stavke na 3 decimale prije sabiranja paketa!)
        const qtyZaPaket = form.jm === 'm3'
            ? parseFloat(unosKol.toFixed(6))
            : parseFloat((komada * vol1Kom).toFixed(6));

        // Strogo razdvajanje: ako je paket u režimu "SLOBODNO" (Bez radnog naloga) ili dimenzija nije na nalogu, NIKADA ga ne veži za Radni Nalog!
        let isNusProizvod = false;
        let currentRnStavka = null;
        let usedStavkaId = null;

        if (paketRezim === 'RN' && radniNalog) {
            const kandidatId = form.rn_stavka_id || (activeEditItem ? activeEditItem.stavka_id : null);
            if (kandidatId) {
                const nadjena = rnStavke.find(rs => rs.id === kandidatId) || null;
                if (nadjena) {
                    const imaRnDim = nadjena.debljinaNum > 0 && nadjena.sirinaNum > 0 && nadjena.duzinaNum > 0;
                    const dimOdgovara = !imaRnDim || (Math.abs(nadjena.debljinaNum - v) < 0.02 && Math.abs(nadjena.sirinaNum - s) < 0.02 && Math.abs(nadjena.duzinaNum - d) < 0.05);
                    if (dimOdgovara) {
                        currentRnStavka = nadjena;
                        usedStavkaId = nadjena.id;
                    }
                }
            }
            if (!currentRnStavka) {
                const poMjeri = pronadjiStavkuNalogaZaDimenziju(rnStavke, {
                    naziv: form.naziv || activeEditItem?.naziv_proizvoda,
                    deb: v,
                    sir: s,
                    duz: d,
                });
                if (poMjeri) {
                    currentRnStavka = poMjeri;
                    usedStavkaId = poMjeri.id;
                }
            }
        }

        // Ako oduzimamo sa postojeće stavke, spriječi oduzimanje veće količine nego što postoji u toj stavci paketa
        if (activeEditItem && updateMode === 'oduzmi') {
            const trenutnoStavkaM3 = parseFloat(activeEditItem.kolicina_final || 0);
            if (qtyZaPaket > trenutnoStavkaM3 + 0.0005) {
                return prikaziDialog({
                    tip: 'upozorenje',
                    naslov: 'Preveliko Oduzimanje',
                    poruka: `Ne možete oduzeti ${qtyZaPaket.toFixed(3)} m³ jer ova stavka u paketu trenutno ima ukupno ${trenutnoStavkaM3.toFixed(3)} m³!`,
                    onCancel: zatvoriDialog
                });
            }
        }

        // Provjeri prekoračenje naručene norme i pri novom unosu i pri "+ Dodaj" dopuni otvorenog paketa
        if (currentRnStavka && !isNusProizvod && (!activeEditItem || updateMode === 'dodaj')) {
            const vecNapravljenoM3 = parseFloat(currentRnStavka.napravljenoM3) || 0;
            const narucenoM3 = parseFloat(currentRnStavka.narucenoM3) || 0;
            const vecNapravljenoKom = parseFloat(currentRnStavka.napravljenoKom) || 0;
            const narucenoKom = parseFloat(currentRnStavka.narucenoKom) || 0;

            const noviTotalM3 = vecNapravljenoM3 + qtyZaPaket;
            const noviTotalKom = vecNapravljenoKom + komada;

            if (narucenoM3 > 0 && (noviTotalM3 > narucenoM3 + 0.001 || (narucenoKom > 0 && s !== 1 && noviTotalKom > narucenoKom + 0.5))) {
                const visakM3 = Math.max(0, noviTotalM3 - narucenoM3);
                const visakPrikaz = pretvoriM3UJedinicu(visakM3, currentRnStavka.jmUnos || currentRnStavka.jm || 'm3', v, s, d);
                const jmLbl = formatirajJmLabel(currentRnStavka.jmUnos || currentRnStavka.jm || 'm3');

                return prikaziDialog({
                    tip: 'greska',
                    naslov: '⚠️ UPOZORENJE: PRELAZITE NARUČENU KOLIČINU!',
                    poruka: `Dodavanjem ove količine prelazite naručenu normu sa Radnog Naloga za:\n\n+ ${visakM3.toFixed(3)} m³${jmLbl !== 'm³' ? `\n+ ${formatirajBrojZaJm(visakPrikaz, currentRnStavka.jmUnos || 'kom')} ${jmLbl}` : ''}\n\nSistem će ovo evidentirati kao VIŠAK. Da li ste sigurni da želite nastaviti?`,
                    confirmText: '🚨 DA, NAPRAVI VIŠAK',
                    cancelText: '✕ PREKINI',
                    onConfirm: () => { izvrsiSnimanjePaketa(qtyZaPaket, isNusProizvod, currentRnStavka, usedStavkaId, komada, v, s, d); zatvoriDialog(); },
                    onCancel: zatvoriDialog
                });
            }
        }
        izvrsiSnimanjePaketa(qtyZaPaket, isNusProizvod, currentRnStavka, usedStavkaId, komada, v, s, d);
    };

    const izvrsiSnimanjePaketa = async (qtyZaPaket, isNusProizvod, currentRnStavka, usedStavkaId, komada, v, s, d) => {
        const timeNowFull = new Date().toISOString();
        const timeNow = new Date().toLocaleTimeString('de-DE');

        const masinaKojaReze = header.masina.replace('PILANA', 'BRENTA').trim();
        const { data: aktuelniRadnici } = await supabase.from('aktivni_radnici').select('radnik_ime').eq('masina_naziv', masinaKojaReze).is('vrijeme_odjave', null);
        const sviOstaliIzPristupa = aktuelniRadnici ? aktuelniRadnici.map(r => r.radnik_ime).filter(ime => ime !== brentista && ime !== viljuskarista) : [];
        const radniciIzPilane = [brentista, viljuskarista, ...sviOstaliIzPristupa].filter(Boolean).join(', ');

        const { data: lastItem } = await supabase.from('paketi').select('created_at').eq('paket_id', selectedIzlazId).order('created_at', { ascending: false }).limit(1).maybeSingle();
        const startTime = lastItem ? lastItem.created_at : new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
        const { data: logs } = await supabase.from('prorez_log').select('trupac_id').eq('masina', masinaKojaReze).gte('created_at', startTime).lte('created_at', timeNowFull);
        const currentTrupciIds = logs ? [...new Set(logs.map(l => l.trupac_id))] : [];

        let error = null;
        const paketJeZaNalog = Boolean(paketRezim === 'RN' && radniNalog && currentRnStavka);

        if (activeEditItem) {
            const postojeciRn = activeEditItem.rn_id || (activeEditItem.broj_veze && activeEditItem.broj_veze !== 'SLOBODNA_ROBA' ? activeEditItem.broj_veze : '');
            const novaKolicinaFinal = updateMode === 'dodaj'
                ? parseFloat(activeEditItem.kolicina_final || 0) + qtyZaPaket
                : Math.max(0, parseFloat(activeEditItem.kolicina_final || 0) - qtyZaPaket);

            // Uvijek izračunaj novu kolicina_ulaz TAČNO u jedinici mjere stavke (activeEditItem.jm) da se m³ i kom nikada ne pomiješaju!
            const stavkaJm = String(activeEditItem.jm || form.jm || 'kom').toLowerCase().trim();
            const novaKolicinaUlaz = parseFloat(
                pretvoriM3UJedinicu(novaKolicinaFinal, stavkaJm, v, s, d).toFixed(stavkaJm === 'kom' ? 2 : 4)
            );

            const updateFields = {
                vrijeme_tekst: timeNow, snimio_korisnik: user?.ime_prezime,
                brentista: brentista, viljuskarista: viljuskarista, radnici_pilana: radniciIzPilane, oznake: odabraneOznake.length > 0 ? odabraneOznake : activeEditItem.oznake,
                broj_veze: postojeciRn ? postojeciRn : 'SLOBODNA_ROBA',
                rn_id: postojeciRn ? postojeciRn : null,
                stavka_id: postojeciRn ? (activeEditItem.stavka_id || usedStavkaId) : null,
                ulaz_trupci_ids: currentTrupciIds.length > 0 ? currentTrupciIds : activeEditItem.ulaz_trupci_ids,
                planirano_m3: postojeciRn ? (parseFloat(form.naruceno) || activeEditItem.planirano_m3 || 0) : 0,
                kolicina_ulaz: novaKolicinaUlaz,
                kolicina_final: parseFloat(novaKolicinaFinal.toFixed(6))
            };

            const spasiOfflineUpdate = () => {
                dodajUOfflineRed({
                    tip: 'PILANA_PAKET_UPDATE',
                    opis: `Dopuna paketa ${selectedIzlazId} (${updateMode === 'oduzmi' ? '-' : '+'}${qtyZaPaket.toFixed(3)} m³)`,
                    data: { rowId: activeEditItem.id, updateFields },
                });
                setIzlazPackageItems(prev => prev.map(it => it.id === activeEditItem.id ? { ...it, ...updateFields } : it));
                setActiveEditItem(prev => prev ? { ...prev, ...updateFields } : prev);
                setForm(f => ({ ...f, kolicina_ulaz: '' }));
            };

            if (daLiJeOffline()) {
                spasiOfflineUpdate();
                return;
            }

            let res = { error: null };
            try {
                res = await supabase.from('paketi').update(updateFields).eq('id', activeEditItem.id);
            } catch (netErr) {
                res = { error: netErr };
            }
            if (res.error && daLiJeMreznaGreska(res.error)) {
                spasiOfflineUpdate();
                return;
            }
            error = res.error;
            if (!error) await zapisiU_Log('IZMJENA_U_PAKETU', `Paket: ${selectedIzlazId}, Proizvod: ${activeEditItem.naziv_proizvoda}, Korekcija: ${updateMode === 'oduzmi' ? '-' : '+'}${qtyZaPaket.toFixed(4)} m³ (${updateMode})`);
        } else {
            const upisBrojVeze = paketJeZaNalog ? radniNalog : 'SLOBODNA_ROBA';
            const upisRnId = paketJeZaNalog ? radniNalog : null;
            const upisStavkaId = paketJeZaNalog ? usedStavkaId : null;

            const payload = {
                paket_id: selectedIzlazId, naziv_proizvoda: form.naziv, debljina: v, sirina: s, duzina: d,
                kolicina_ulaz: form.kolicina_ulaz, jm: form.jm, kolicina_final: qtyZaPaket,
                mjesto: header.mjesto, masina: header.masina,
                snimio_korisnik: user?.ime_prezime, brentista: brentista, viljuskarista: viljuskarista, radnici_pilana: radniciIzPilane,
                ulaz_trupci_ids: currentTrupciIds,
                broj_veze: upisBrojVeze,
                rn_id: upisRnId,
                stavka_id: upisStavkaId,
                vrijeme_tekst: timeNow, datum_yyyy_mm: header.datum, oznake: odabraneOznake, je_nusproizvod: false,
                planirano_m3: paketJeZaNalog ? (parseFloat(form.naruceno) || 0) : 0
            };

            if (daLiJeOffline()) {
                dodajUOfflineRed({
                    tip: 'PILANA_PAKET_INSERT',
                    opis: `Paket ${selectedIzlazId} — ${form.naziv} (${qtyZaPaket.toFixed(3)} m³)`,
                    data: { payload },
                });
                setForm(f => ({ ...f, kolicina_ulaz: '' })); setOdabraneOznake([]); setActiveEditItem(null);
                return;
            }

            let res = { error: null };
            try {
                res = await supabase.from('paketi').insert([payload]);
            } catch (netErr) {
                if (daLiJeMreznaGreska(netErr)) {
                    dodajUOfflineRed({
                        tip: 'PILANA_PAKET_INSERT',
                        opis: `Paket ${selectedIzlazId} — ${form.naziv} (${qtyZaPaket.toFixed(3)} m³)`,
                        data: { payload },
                    });
                    setForm(f => ({ ...f, kolicina_ulaz: '' })); setOdabraneOznake([]); setActiveEditItem(null);
                    return;
                }
                res = { error: netErr };
            }
            error = res.error;
            if (error && daLiJeMreznaGreska(error)) {
                dodajUOfflineRed({
                    tip: 'PILANA_PAKET_INSERT',
                    opis: `Paket ${selectedIzlazId} — ${form.naziv} (${qtyZaPaket.toFixed(3)} m³)`,
                    data: { payload },
                });
                setForm(f => ({ ...f, kolicina_ulaz: '' })); setOdabraneOznake([]); setActiveEditItem(null);
                return;
            }
            if (!error) {
                // Ako se dodaje nova stavka u ranije zaključen paket, ponovo otvori sve njegove redove radi konzistentnog statusa
                await supabase.from('paketi').update({ closed_at: null }).eq('paket_id', selectedIzlazId).not('closed_at', 'is', null);
                await zapisiU_Log('DODANA_STAVKA_U_PAKET', `Paket: ${selectedIzlazId}, Proizvod: ${form.naziv}, Količina: ${qtyZaPaket.toFixed(3)} m³`);
            }
        }

        if (error) return prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: error.message, onCancel: zatvoriDialog });

        const editedId = activeEditItem?.id || null;
        const rnZaSinhronizaciju = activeEditItem
            ? (activeEditItem.rn_id || (activeEditItem.broj_veze && activeEditItem.broj_veze !== 'SLOBODNA_ROBA' ? activeEditItem.broj_veze : ''))
            : (paketJeZaNalog ? radniNalog : '');

        setZadnjaSnimljenaAkcija({
            tekst: `${activeEditItem && updateMode === 'oduzmi' ? 'Oduzeto' : 'Dodano'} ${formatirajBrojZaJm(form.kolicina_ulaz, form.jm)} ${formatirajJmLabel(form.jm)} (${formatBrojBHS(qtyZaPaket, 3, { minDecimale: 3 })} m³)${rnZaSinhronizaciju ? ` • ${rnZaSinhronizaciju}` : ' • Slobodan lager'}`,
            vrijeme: timeNow,
        });
        if (rnZaSinhronizaciju) {
            await sinhronizujRadniNalog(rnZaSinhronizaciju, header.masina);
            if (String(radniNalog || '').toUpperCase() === String(rnZaSinhronizaciju).toUpperCase()) {
                await handleNalogSelect(rnZaSinhronizaciju, { dodajUTablu: false });
            }
        }

        // Opcija B: Osvježi paket, OSTANI u otvorenom skočnom Fokus Prozoru i u "+ Dodaj / - Oduzmi" modu za taj paket!
        await fetchIzlaz(selectedIzlazId, { autoSelectEdit: true, keepEditItemId: editedId, fokusiraj: false });
        ucitajSveZapoocetePakete();
        setForm(f => ({ ...f, kolicina_ulaz: '' }));
        setTimeout(() => kolicinaInputRef.current?.focus(), 80);
    };

    const obrisiStavkuIzPaketa = async (item, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje', naslov: 'Brisanje Stavke',
            poruka: `Da li ste sigurni da želite OBRISATI stavku iz ovog paketa?\n(Sistem će automatski uskladiti i količine na Radnom Nalogu!)`,
            confirmText: '🗑️ OBRIŠI', cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                await supabase.from('paketi').delete().eq('id', item.id);
                await zapisiU_Log('OBRISANA_STAVKA_IZ_PAKETA', `Paket: ${selectedIzlazId}, Proizvod: ${item.naziv_proizvoda}, Količina: ${item.kolicina_final} m³`);

                const rnVeza = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : null);
                if (rnVeza) {
                    await sinhronizujRadniNalog(rnVeza, header.masina);
                    handleNalogSelect(rnVeza);
                }

                fetchIzlaz(selectedIzlazId);
                ucitajSveZapoocetePakete();
                zatvoriDialog();
            },
            onCancel: zatvoriDialog
        });
    };

    const isConcludingRef = useRef(false);

    const zakljuciPaket = async (pid) => {
        if (izlazPackageItems.length === 0) {
            if (selectedIzlazId === pid) { setSelectedIzlazId(''); setPaketModalOpen(false); setZadnjaSnimljenaAkcija(null); }
            return prikaziDialog({ tip: 'info', naslov: 'Prazan Paket', poruka: `Prazan paket ${pid} je zatvoren i oslobođen.`, onCancel: zatvoriDialog });
        }
        prikaziDialog({
            tip: 'info', naslov: 'Zaključi Paket?',
            poruka: `Da li ste sigurni da želite ZAKLJUČITI paket ${pid}?`,
            confirmText: '🏁 ZAKLJUČI', cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                if (isConcludingRef.current) return;
                isConcludingRef.current = true;
                zatvoriDialog();
                try {
                    const { data: vecZakljucen } = await supabase.from('paketi').select('closed_at').eq('paket_id', pid).not('closed_at', 'is', null).limit(1);
                    await supabase.from('paketi').update({ closed_at: new Date().toISOString() }).eq('paket_id', pid);
                    if (!vecZakljucen || vecZakljucen.length === 0) {
                        await zapisiU_Log('ZAKLJUČEN_PAKET', `Paket: ${pid} je uspješno zaključen.`);
                    }

                    const stavkeZaPrint = [...izlazPackageItems];
                    if (selectedIzlazId === pid) {
                        setSelectedIzlazId('');
                        setIzlazPackageItems([]);
                        setPaketModalOpen(false);
                        setZadnjaSnimljenaAkcija(null);
                    }
                    await ucitajSveZapoocetePakete();
                    if (radniNalogRef.current) {
                        handleNalogSelect(radniNalogRef.current, { dodajUTablu: false });
                    }

                    prikaziDialog({
                        tip: 'uspjeh', naslov: 'Uspješno Zaključeno!',
                        poruka: `Paket ${pid} je uspješno zaključen.\nŽelite li odmah isprintati A5 deklaraciju za ovaj paket?`,
                        confirmText: '🖨️ DA, ŠTAMPAJ', cancelText: '✕ NE TREBA',
                        onConfirm: () => {
                            const paketRnZaPrint = stavkeZaPrint[0]?.rn_id || (stavkeZaPrint[0]?.broj_veze && stavkeZaPrint[0]?.broj_veze !== 'SLOBODNA_ROBA' ? stavkeZaPrint[0]?.broj_veze : '');
                            const stavkaNaloga = paketRnZaPrint ? rnStavke.find(s => s.id === stavkeZaPrint[0]?.stavka_id || s.naziv_proizvoda === stavkeZaPrint[0]?.naziv_proizvoda) : null;
                            if (paketRnZaPrint && stavkaNaloga && stavkaNaloga.isFazni) {
                                supabase.from('radni_nalozi').select('tehnologija_jsonb').eq('id', paketRnZaPrint).single().then(({ data: rnDb }) => {
                                    const teh = rnDb?.tehnologija_jsonb?.[stavkaNaloga.id] || [];
                                    printFaznaDeklaracijaPaketa(pid, stavkeZaPrint, paketRnZaPrint, header.masina, teh);
                                });
                            } else { printDeklaracijaPaketa(pid, stavkeZaPrint, paketRnZaPrint || 'SLOBODNA_ROBA'); }
                            zatvoriDialog();
                        },
                        onCancel: zatvoriDialog
                    });
                } finally {
                    isConcludingRef.current = false;
                }
            },
            onCancel: zatvoriDialog
        });
    };

    if (!header?.masina) {
        return (
            <div className="p-4 max-w-2xl mx-auto space-y-6 font-bold animate-in fade-in">
                <MasterHeader header={header} setHeader={setHeader} onExit={onExit} user={user} saas={saas} />
                <div className="bg-red-900/30 border border-red-500 p-10 rounded-[var(--radius-box)] text-center shadow-2xl mt-10 backdrop-blur-[var(--glass-blur)]">
                    <span className="text-6xl block mb-4 animate-bounce">⚠️</span>
                    <h2 className="text-2xl text-red-400 font-black uppercase tracking-widest">Mašina nije odabrana!</h2>
                </div>
            </div>
        );
    }

    const legacyCardBg = saas.ui.boja_kartice && saas.ui.boja_kartice !== '#1e293b' ? saas.ui.boja_kartice : undefined;
    const legacyTextColor = saas.ui.boja_slova && saas.ui.boja_slova !== '#ffffff' ? saas.ui.boja_slova : undefined;

    return (
        <div className="p-4 max-w-7xl mx-auto space-y-6 animate-in fade-in font-sans pb-24" style={legacyTextColor ? { color: legacyTextColor } : undefined}>
            <PametniDialog {...dialog} />
            <MasterHeader header={header} setHeader={setHeader} onExit={onExit} user={user} modulIme="pilana" saas={saas} />

            {saas.isEditMode && (
                <div className="bg-amber-950/30 p-4 rounded-2xl border-2 border-amber-500/50 mb-6 shadow-xl flex flex-col md:flex-row items-stretch md:items-end gap-4">
                    <div className="flex-1">
                        <label className="text-[10px] text-amber-400 uppercase font-black block mb-1">✏️ Naslov Skenera (Pilana):</label>
                        <input type="text" value={saas.ui.naslov_skenera || ''} onChange={e => saas.setUi({ ...saas.ui, naslov_skenera: e.target.value })} className="w-full p-2.5 bg-slate-950 text-amber-300 border border-amber-500/40 rounded-xl font-bold text-xs" />
                    </div>
                    <p className="text-[10px] text-amber-200/80 font-bold md:max-w-xs leading-snug">
                        🎨 Sve boje, okvire, fontove, dropdown menije, dimenzije i započete pakete uređujete uživo u desnom <strong>Design Studio</strong> panelu!
                    </p>
                </div>
            )}

            <h2 className="text-theme-accent text-center font-black tracking-widest uppercase text-xl md:text-2xl drop-shadow-md flex items-center justify-center gap-3">
                🪵 Pilana - Izlaz Daske (Dimenzije u cm)
            </h2>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 space-y-6 flex flex-col">
                    <div data-ds="card" className="bg-theme-card p-6 rounded-[var(--radius-box)] shadow-2xl transition-all border border-theme-border backdrop-blur-[var(--glass-blur)] relative z-30 overflow-visible" style={legacyCardBg ? { backgroundColor: legacyCardBg } : undefined}>
                        <h3 className="text-[10px] text-theme-muted uppercase font-black tracking-widest mb-4 flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-theme-accent"></span> Ekipa na mašini</h3>
                        <div data-ds="team-section" className="space-y-4 overflow-visible">
                            {/* 🟢 STEPENASTI Z-INDEX: Gornje polje z-30, donje z-20 */}
                            <div className="w-full relative z-30">
                                <label className="text-[8px] text-theme-muted uppercase ml-2 block mb-1">👨‍🔧 BRENTISTA (IZ PROREZA)</label>
                                <MasterSearch data={radniciList} poljaZaPretragu={['naziv']} value={brentista} onSelect={r => handleBrentistaChange(r.naziv)} placeholder="Odaberi brentistu..." />
                            </div>
                            <div className="w-full relative z-20">
                                <label className="text-[8px] text-theme-muted uppercase ml-2 block mb-1">🚜 VILJUŠKARISTA</label>
                                <MasterSearch data={radniciList} poljaZaPretragu={['naziv']} value={viljuskarista} onSelect={r => handleViljuskaristaChange(r.naziv)} placeholder="Odaberi viljuškaristu..." />
                            </div>
                        </div>
                    </div>

                    <div data-ds="card" className="bg-theme-card p-6 rounded-[var(--radius-box)] shadow-2xl border border-theme-border backdrop-blur-[var(--glass-blur)] relative z-20 overflow-visible" style={legacyCardBg ? { backgroundColor: legacyCardBg } : undefined}>
                        <div className="flex justify-between items-center mb-3 gap-2">
                            <h3 className="text-[10px] text-theme-accent uppercase font-black tracking-widest flex items-center gap-2">📋 Započeti Radni Nalozi ({zapocetiNaloziDetalji.length})</h3>
                            {radniNalog && (
                                <button
                                    type="button"
                                    onClick={() => { setRadniNalog(''); setRnStavke([]); }}
                                    className="text-[9px] text-sky-300 hover:text-white uppercase bg-sky-900/30 hover:bg-sky-600 px-2.5 py-1 rounded-lg border border-sky-500/40 transition-all font-black"
                                >
                                    🆓 Poništi filter naloga
                                </button>
                            )}
                        </div>

                        <MasterSearch
                            data={aktivniNalozi}
                            poljaZaPretragu={['id', 'kupac_naziv']}
                            value={nalogPretraga}
                            clearOnSelect={true}
                            onChange={val => setNalogPretraga(val)}
                            onSelect={n => handleNalogSelect(n.id)}
                            onScanClick={() => { setScanTarget('nalog'); setIsScanning(true); }}
                            placeholder="+ Dodaj radni nalog u rad (broj, kupac ili sken)..."
                            renderItem={(n) => {
                                const vecDodat = zapocetiNaloziIds.includes(String(n.id || '').toUpperCase());
                                return (
                                    <div className="flex items-center justify-between gap-2">
                                        <div>
                                            <div className="text-xs font-black text-theme-text">{n.id}</div>
                                            <div className="text-[10px] text-slate-400 mt-0.5">{n.kupac_naziv} | <span className="text-amber-400">{n.status}</span></div>
                                        </div>
                                        {vecDodat && <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-black uppercase shrink-0">✓ U radu</span>}
                                    </div>
                                );
                            }}
                        />

                        {/* PLOČICE ZAPOČETIH RADNIH NALOGA NA MAŠINI (VIŠE NALOGA ISTOVREMENO) */}
                        <div data-testid="pilana-zapoceti-nalozi-grid" className="mt-4 space-y-2">
                            {zapocetiNaloziDetalji.length === 0 ? (
                                <div className="p-3.5 rounded-xl border border-dashed border-theme-border text-center text-[11px] text-theme-muted font-bold">
                                    Nema dodanih radnih naloga na tabli. Pretražite iznad za dodavanje jednog ili više naloga, ili radite slobodne pakete bez naloga.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {zapocetiNaloziDetalji.map(n => {
                                        const isAktivanRn = String(radniNalog || '').toUpperCase() === n.id;
                                        return (
                                            <div
                                                key={n.id}
                                                data-testid={`pilana-rn-tile-${n.id}`}
                                                onClick={() => {
                                                    if (isAktivanRn) {
                                                        setRadniNalog('');
                                                        setRnStavke([]);
                                                    } else {
                                                        handleNalogSelect(n.id);
                                                    }
                                                }}
                                                className={`cursor-pointer p-3 rounded-xl border-2 transition-all shadow-sm flex flex-col justify-between gap-1.5 ${
                                                    isAktivanRn
                                                        ? 'bg-purple-600/25 border-purple-400 shadow-[0_0_16px_rgba(168,85,247,0.3)]'
                                                        : 'bg-theme-panel border-theme-border hover:border-purple-400/60'
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-1.5">
                                                    <div className="min-w-0">
                                                        <div className="text-xs font-black font-mono text-theme-text truncate flex items-center gap-1.5">
                                                            <span className={`w-2 h-2 rounded-full shrink-0 ${isAktivanRn ? 'bg-purple-400 animate-pulse' : 'bg-slate-500'}`} />
                                                            {n.id}
                                                        </div>
                                                        <div className="text-[10px] font-black text-amber-400 truncate mt-0.5">
                                                            {n.kupac || 'Kupac'}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        data-testid={`pilana-rn-remove-${n.id}`}
                                                        onClick={(e) => izbaciIzZapocetihNaloga(n.id, e)}
                                                        title="Izbaci nalog sa radne table (možeš ga ponovo dodati bilo kad)"
                                                        className="w-6 h-6 rounded-lg bg-red-500/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 text-[10px] font-black flex items-center justify-center shrink-0 transition-colors"
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                                <div className="flex items-center justify-between text-[9px] font-black uppercase pt-1 border-t border-theme-border/60">
                                                    <span className={isAktivanRn ? 'text-purple-300' : 'text-theme-muted'}>
                                                        {isAktivanRn ? '✓ Aktivan filter' : 'Klikni za fokus'}
                                                    </span>
                                                    <span className={n.otvoreniPaketi > 0 ? 'text-emerald-400 font-mono' : 'text-theme-muted'}>
                                                        📦 {n.otvoreniPaketi} otv.{n.otvorenoM3 > 0 ? ` (${formatBrojBHS(n.otvorenoM3, 3, { minDecimale: 3 })} m³)` : ''}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {rnStavke.length > 0 && (
                            <div className="mt-4 space-y-2 border-t border-theme-border pt-4 max-h-[450px] overflow-y-auto pr-2 custom-scrollbar">
                                <span className="text-[10px] text-theme-accent uppercase font-black mb-2 block tracking-widest">Stavke na nalogu (Klikni za otvaranje paketa / izradu):</span>
                                {rnStavke.map(s => {
                                    const preostaloM3 = s.narucenoM3 - s.napravljenoM3;
                                    const preostaloKom = s.narucenoKom - s.napravljenoKom;
                                    const imaViska = preostaloM3 < -0.001 || preostaloKom < 0;
                                    const jeGotovo = !imaViska && preostaloM3 <= 0.001 && preostaloKom <= 0;
                                    const otvoreniZaStavku = dohvatiOtvorenePaketeStavke(s);
                                    const otvoreniUpper = new Set(otvoreniZaStavku.map(pid => String(pid).toUpperCase().trim()));
                                    const zatvoreniZaStavku = (s.paketiIds || []).filter(pid => !otvoreniUpper.has(String(pid).toUpperCase().trim()));

                                    return (
                                        <div
                                            key={s.id}
                                            data-testid={`rn-stavka-card-${s.id}`}
                                            onClick={() => klikNaStavkuNaloga(s)}
                                            className={`flex flex-col p-4 rounded-xl cursor-pointer transition-all border shadow-md group ${imaViska ? 'bg-red-950/20 border-red-500/50 hover:border-red-400' : otvoreniZaStavku.length > 0 ? 'bg-emerald-950/20 border-emerald-500/50 hover:border-emerald-400' : jeGotovo ? 'bg-emerald-950/10 border-emerald-500/30 hover:border-emerald-400' : 'bg-theme-panel border-theme-border hover:border-theme-accent'}`}
                                        >

                                            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center">
                                                <div className="flex-1 min-w-0 pr-4">
                                                    <div className={`text-xs font-black transition-colors truncate ${imaViska ? 'text-red-400' : 'text-theme-text group-hover:text-theme-accent'}`}>{s.dimenzije ? `${s.dimenzije} cm | ` : ''}{s.naziv_proizvoda}</div>
                                                    <div className="text-[10px] text-theme-muted mt-1 font-bold flex flex-wrap items-center gap-1.5">
                                                        {s.isFazni ? <span className="text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30">FAZA: {header.masina}</span> : ''}
                                                        <span>ŠIFRA: {s.sifra_proizvoda}</span>
                                                    </div>

                                                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                                        {otvoreniZaStavku.map(pid => (
                                                            <button
                                                                key={pid}
                                                                type="button"
                                                                data-testid={`rn-stavka-open-pkg-${pid}`}
                                                                onClick={(e) => { e.stopPropagation(); klikNaStavkuNaloga(s, { ciljniPaketId: pid }); }}
                                                                className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/50 text-[10px] font-black font-mono transition-colors flex items-center gap-1 shadow-sm"
                                                                title={`Klikni za direktno uređivanje započetog paketa ${pid}`}
                                                            >
                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                                                📦 OTVORI {pid}
                                                            </button>
                                                        ))}
                                                        <button
                                                            type="button"
                                                            data-testid={`rn-stavka-new-pkg-${s.id}`}
                                                            onClick={(e) => { e.stopPropagation(); klikNaStavkuNaloga(s, { forsirajNoviPaket: true }); }}
                                                            className="px-2.5 py-1 rounded-lg bg-theme-accent/15 hover:bg-theme-accent text-theme-accent hover:text-white border border-theme-accent/40 text-[9px] font-black uppercase transition-colors"
                                                            title="Započni novi paket za ovu stavku radnog naloga"
                                                        >
                                                            + Novi paket
                                                        </button>
                                                    </div>

                                                    {zatvoreniZaStavku.length > 0 && (
                                                        <div className="mt-2 text-[9px] font-black text-slate-400 bg-black/20 px-2.5 py-1.5 rounded-lg border border-theme-border/50 break-words">
                                                            🏁 ZAKLJUČENI PAKETI: <span className="text-amber-400 font-mono">{zatvoreniZaStavku.join(', ')}</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="text-right mt-3 xl:mt-0 bg-theme-card/80 p-3 rounded-lg border border-theme-border w-full xl:w-auto shadow-inner min-w-[160px]">
                                                    <div className="flex justify-between gap-4 text-[10px] border-b border-theme-border/50 pb-1 mb-1">
                                                        <span className="text-slate-500">Volumen:</span>
                                                        <span className="font-black text-theme-text">{s.narucenoM3.toFixed(3)} <span className="text-slate-500">m³</span> <span className={imaViska ? "text-red-400 ml-1" : "text-emerald-500 ml-1"}>({s.napravljenoM3.toFixed(3)})</span></span>
                                                    </div>
                                                    <div className="flex justify-between gap-4 text-[10px] border-b border-theme-border/50 pb-1 mb-1">
                                                        <span className="text-slate-500">Komada:</span>
                                                        <span className="font-black text-theme-text">{s.narucenoKom} <span className="text-slate-500">kom</span> <span className={imaViska ? "text-red-400 ml-1" : "text-emerald-500 ml-1"}>({s.napravljenoKom})</span></span>
                                                    </div>
                                                    <div className="text-xs mt-2 text-right">
                                                        {imaViska ? (
                                                            <span className="text-red-500 font-black">VIŠAK: {Math.abs(preostaloM3).toFixed(3)} m³ ({Math.abs(preostaloKom)} kom) ⚠️</span>
                                                        ) : jeGotovo ? (
                                                            <span className="text-emerald-500 font-black">GOTOVO ✅</span>
                                                        ) : (
                                                            <span className="text-amber-500 font-black">Fali: {preostaloM3.toFixed(3)} m³ ({preostaloKom} kom)</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            {s.skica_url && (
                                                <div className="mt-3 pt-2 border-t border-theme-border">
                                                    <button onClick={(e) => { e.stopPropagation(); window.open(s.skica_url, '_blank'); }} className="text-[9px] bg-theme-accent/20 text-theme-accent px-3 py-1.5 rounded-lg border border-theme-accent/30 flex items-center gap-2 hover:bg-theme-accent hover:text-white transition-colors font-black uppercase tracking-widest w-fit">
                                                        📎 Prikaz Skice / PDF-a
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                </div>

                <div className="lg:col-span-7 space-y-6">
                    {/* 🟢 POPRAVLJENO: overflow-visible umjesto overflow-hidden */}
                    <div data-ds="card" className={`bg-theme-card p-8 rounded-[var(--radius-box)] shadow-[0_0_40px_rgba(0,0,0,0.3)] border backdrop-blur-[var(--glass-blur)] relative overflow-visible group border-theme-accent/40`} style={legacyCardBg ? { backgroundColor: legacyCardBg } : undefined}>
                        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-theme-accent to-transparent opacity-50"></div>
                        <label className={`uppercase text-theme-accent block mb-4 font-black tracking-widest text-center`} style={{ fontSize: `${saas.ui.velicina_naslova}px` }}>
                            {saas.ui.naslov_skenera || "SKENIRAJ ILI UPIŠI NOVI PAKET (Dimenzije u cm)"}
                        </label>
                        <div ref={izlazSearchRef} className="relative mb-8 z-40">
                            <div data-ds="dropdown-field" className={`flex bg-theme-panel border-2 rounded-2xl overflow-hidden shadow-inner focus-within:shadow-[inset_0_0_20px_rgba(0,0,0,0.5)] transition-all h-20 ${saas.isEditMode ? 'border-amber-500/50' : 'border-theme-accent/50 focus-within:border-theme-accent'}`}>
                                <input data-ds="dropdown-input" value={izlazScan} onFocus={() => setIzlazDropdownOpen(true)} onClick={() => setIzlazDropdownOpen(true)} onChange={e => handleIzlazInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleIzlazInput(izlazScan, true); else if (e.key === 'Escape') setIzlazDropdownOpen(false); }} autoComplete="off" className="flex-1 min-w-0 px-4 md:px-6 bg-transparent text-lg md:text-2xl text-center text-theme-text outline-none uppercase font-black placeholder:text-theme-muted/30 tracking-widest" placeholder="SKENIRAJ ILI UPIŠI PAKET..." />
                                <button type="button" onClick={() => setIzlazDropdownOpen((v) => !v)} title="Prikaži započete pakete" className="shrink-0 px-4 bg-theme-card/60 text-theme-muted hover:text-theme-text font-black text-sm border-l border-theme-border">{izlazDropdownOpen ? '▲' : '▼'}</button>
                                <button type="button" onClick={() => { setIzlazDropdownOpen(false); setScanTarget('izlaz'); setIsScanning(true); }} data-ds="primary-btn" className="shrink-0 px-6 md:px-8 bg-theme-accent text-white font-black hover:opacity-80 transition-colors text-2xl flex items-center justify-center shadow-lg">📷</button>
                            </div>
                            {izlazDropdownOpen && (filtriraniZapocetiPilana.length > 0 || izlazScan.trim()) && (
                                <div data-ds="dropdown-menu" className="absolute left-0 right-0 top-[calc(100%+8px)] z-[300] bg-theme-card border-2 border-theme-accent/50 rounded-2xl shadow-2xl overflow-hidden">
                                    {izlazScan.trim() && !aktivniPaketiInfo.some((p) => normalizujZaPretragu(p.id) === normalizujZaPretragu(izlazScan)) && (
                                        <div
                                            data-ds="dropdown-item"
                                            onMouseDown={(e) => { e.preventDefault(); processIzlaz(izlazScan); }}
                                            className="px-4 py-3 bg-theme-accent/15 hover:bg-theme-accent hover:text-white cursor-pointer flex items-center justify-between border-b border-theme-border transition-colors"
                                        >
                                            <span className="text-xs font-black uppercase">✨ Kreiraj / otvori novi paket: <span className="font-mono ml-1">{izlazScan.toUpperCase().trim()}</span></span>
                                            <span className="text-[10px] font-black uppercase opacity-80">Enter ↵</span>
                                        </div>
                                    )}
                                    {filtriraniZapocetiPilana.length > 0 && (
                                        <div className="max-h-60 overflow-y-auto custom-scrollbar divide-y divide-theme-border/60">
                                            {filtriraniZapocetiPilana.map((p) => (
                                                <div
                                                    key={p.id}
                                                    data-ds="dropdown-item"
                                                    data-ds-selected={selectedIzlazId === p.id ? 'true' : 'false'}
                                                    onMouseDown={(e) => { e.preventDefault(); processIzlaz(p.id); }}
                                                    className="px-4 py-3 hover:bg-theme-panel cursor-pointer flex items-center justify-between gap-2 transition-colors"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-black text-theme-text font-mono">{p.id} <span className="text-[10px] text-theme-accent font-sans ml-1">{p.dimenzija}</span></div>
                                                        <div className="text-[10px] text-theme-muted font-bold truncate">{p.proizvod} • {p.stavke} {p.stavke === 1 ? 'stavka' : 'stavki'}</div>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        {p.unesenoTekst && <div className="text-xs font-black text-amber-400">{p.unesenoTekst}</div>}
                                                        <div className="text-xs font-black text-emerald-400">{p.m3.toFixed(3)} m³</div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="mt-8 pt-6 border-t border-theme-border">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <label className="text-[10px] text-theme-muted uppercase font-black tracking-widest flex items-center gap-2 flex-wrap">
                                    <span>📦 Započeti Paketi:</span>
                                    {radniNalog && !prikaziSvePaketeOverride ? (
                                        <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 text-[9px] font-black">
                                            📋 {radniNalog} + 🆓 Bez naloga ({prikazaniZapocetiPaketi.length})
                                        </span>
                                    ) : (
                                        <span className="px-2.5 py-0.5 rounded-full bg-theme-panel text-theme-accent border border-theme-border text-[9px] font-black">
                                            Svi otvoreni na mašini ({aktivniPaketiInfo.length})
                                        </span>
                                    )}
                                </label>
                                {radniNalog && (skriveniPaketiDrugihNalogaBroj > 0 || prikaziSvePaketeOverride) && (
                                    <button
                                        type="button"
                                        onClick={() => setPrikaziSvePaketeOverride(v => !v)}
                                        className="text-[9px] font-black uppercase px-2.5 py-1 rounded-lg bg-theme-panel border border-theme-border text-theme-muted hover:text-theme-text transition-colors"
                                    >
                                        {prikaziSvePaketeOverride ? `Vrati filter (${radniNalog} + Bez RN)` : `👁️ Prikaži i ostale naloge (+${skriveniPaketiDrugihNalogaBroj})`}
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
                                {prikazaniZapocetiPaketi.length === 0 && (
                                    <div className="col-span-full text-xs text-theme-muted italic border border-dashed border-theme-border p-6 rounded-xl text-center">
                                        {radniNalog
                                            ? `Trenutno nema započetih paketa za nalog ${radniNalog} niti slobodnih paketa bez naloga.`
                                            : 'Trenutno nema započetih paketa na ovoj mašini...'}
                                    </div>
                                )}
                                {prikazaniZapocetiPaketi.map(p => {
                                    const isSel = selectedIzlazId === p.id;
                                    const nf = p.normaInfo;
                                    const nfJmLbl = nf ? formatirajJmLabel(nf.prikazJm) : '';
                                    return (
                                        <div
                                            key={p.id}
                                            data-ds="pkg-card"
                                            data-testid={`open-pkg-tile-${p.id}`}
                                            data-ds-selected={isSel ? 'true' : 'false'}
                                            onClick={() => {
                                                setSelectedIzlazId(p.id);
                                                setZadnjaSnimljenaAkcija(null);
                                                setPrikaziStavkeUPaketu(false);
                                                setPaketModalOpen(true);
                                                fetchIzlaz(p.id, { autoSelectEdit: true, fokusiraj: true });
                                            }}
                                            className={`cursor-pointer flex flex-col p-4 rounded-2xl border-2 transition-all shadow-md group ${isSel ? 'bg-theme-accent border-theme-accent shadow-[0_0_20px_rgba(var(--theme-accent-rgb),0.45)] scale-[1.02]' : 'bg-theme-panel border-theme-border hover:border-theme-accent/70'}`}
                                        >
                                            <div className="flex justify-between items-start gap-1.5 mb-1.5">
                                                <span data-ds="pkg-title" className={`text-xl font-black font-mono truncate ${isSel ? 'text-white' : 'text-theme-text'}`}>{p.id}</span>
                                                <span className={`text-[9px] px-2 py-0.5 rounded-lg border font-black shrink-0 ${isSel ? 'bg-black/35 border-white/25 text-white' : 'bg-black/30 border-white/10 text-theme-muted'}`}>
                                                    {p.stavke} {p.stavke === 1 ? 'stavka' : 'stavki'}
                                                </span>
                                            </div>
                                            {p.rnId ? (
                                                <div className={`text-[9px] font-black uppercase truncate mb-1 ${isSel ? 'text-amber-200' : 'text-purple-400'}`}>
                                                    📋 {p.rnId}{p.kupac ? ` • ${p.kupac}` : ''}
                                                </div>
                                            ) : (
                                                <div className={`text-[9px] font-black uppercase truncate mb-1 ${isSel ? 'text-sky-100' : 'text-sky-400'}`}>
                                                    🆓 Bez radnog naloga (Slobodan lager)
                                                </div>
                                            )}
                                            <div data-ds="pkg-sub" className={`text-xs font-black mb-0.5 line-clamp-1 ${isSel ? 'text-white' : 'text-theme-accent'}`}>{p.dimenzija}</div>
                                            <div data-ds="pkg-sub" className={`text-[10px] font-bold line-clamp-1 mb-2 ${isSel ? 'text-white/80' : 'text-slate-400'}`}>{p.proizvod}</div>

                                            {nf && (
                                                <div className={`mb-2.5 p-2.5 rounded-xl border text-[10px] space-y-1 ${isSel ? 'bg-black/30 border-white/20 text-white' : 'bg-theme-card/80 border-theme-border text-theme-text'}`}>
                                                    <div className="flex justify-between items-center gap-1">
                                                        <span className={isSel ? 'text-white/75 font-bold' : 'text-theme-muted font-bold'}>Naručeno:</span>
                                                        <span className="font-black font-mono">
                                                            {formatirajBrojZaJm(nf.narucenoPrikaz, nf.prikazJm)} {nfJmLbl}
                                                            {nf.prikazJm !== 'm3' && <span className="opacity-75"> ({formatBrojBHS(nf.narucenoM3, 3, { minDecimale: 3 })} m³)</span>}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between items-center gap-1">
                                                        <span className={isSel ? 'text-white/75 font-bold' : 'text-theme-muted font-bold'}>Još fali:</span>
                                                        {nf.imaViska ? (
                                                            <span className={`font-black font-mono ${isSel ? 'text-red-200' : 'text-red-400'}`}>
                                                                VIŠAK +{formatirajBrojZaJm(Math.abs(nf.faliPrikaz), nf.prikazJm)} {nfJmLbl}
                                                            </span>
                                                        ) : nf.jeGotovo ? (
                                                            <span className={`font-black ${isSel ? 'text-emerald-200' : 'text-emerald-400'}`}>GOTOVO ✅</span>
                                                        ) : (
                                                            <span className={`font-black font-mono ${isSel ? 'text-amber-200' : 'text-amber-400'}`}>
                                                                {formatirajBrojZaJm(Math.max(0, nf.faliPrikaz), nf.prikazJm)} {nfJmLbl}
                                                                {nf.prikazJm !== 'm3' && <span className="opacity-80"> ({formatBrojBHS(Math.max(0, nf.faliM3), 3, { minDecimale: 3 })} m³)</span>}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="w-full h-1.5 rounded-full bg-black/40 overflow-hidden">
                                                        <div
                                                            className={`h-full transition-all ${nf.imaViska ? 'bg-red-400' : nf.jeGotovo ? 'bg-emerald-400' : 'bg-amber-400'}`}
                                                            style={{ width: `${Math.min(100, Math.max(0, nf.procenat))}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            )}

                                            <div className={`mt-auto pt-2 border-t ${isSel ? 'border-white/20' : 'border-theme-border/60'} flex items-center justify-between gap-2`}>
                                                <span className={`text-[9px] font-black uppercase ${isSel ? 'text-white' : 'text-theme-accent group-hover:underline'}`}>
                                                    {isSel && paketModalOpen ? '✏️ Otvoren prozor' : '➕/➖ Klikni za rad'}
                                                </span>
                                                <div className="text-right">
                                                    {p.unesenoTekst && p.jmGrupe?.[0]?.jm !== 'm3' && (
                                                        <div data-ds="pkg-title" className={`text-[11px] font-black ${isSel ? 'text-white' : 'text-amber-400'}`}>
                                                            {p.unesenoTekst}
                                                        </div>
                                                    )}
                                                    <div data-ds="pkg-total" className={`text-[10px] font-black uppercase ${isSel ? 'text-white' : 'text-slate-400'}`}>
                                                        Paket: <span className={isSel ? 'text-white text-sm font-mono' : 'text-emerald-400 text-sm font-mono'}>{formatBrojBHS(p.m3, 3, { minDecimale: 3 })} m³</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* KOMPAKTNA TRAKA AKO JE PAKET ODABRAN, A SKOČNI PROZOR PRIVREMENO ZATVOREN NA X */}
                    {selectedIzlazId && !paketModalOpen && (
                        <div className="bg-theme-card p-4 rounded-2xl border-2 border-theme-accent/50 shadow-xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
                            <div className="flex items-center gap-2.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-theme-accent animate-pulse" />
                                <div>
                                    <span className="text-[10px] font-black uppercase text-theme-muted block">Aktivni paket u radu</span>
                                    <span className="text-sm font-black text-theme-text font-mono">
                                        {selectedIzlazId} • <span className="text-emerald-400">{formatBrojBHS(trenutniPaketZbir.ukupnoM3, 3, { minDecimale: 3 })} m³</span>
                                        {trenutniPaketZbir.unesenoTekst ? <span className="text-amber-400 ml-1.5">({trenutniPaketZbir.unesenoTekst})</span> : ''}
                                    </span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 w-full sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => { setPaketModalOpen(true); setTimeout(() => kolicinaInputRef.current?.focus(), 100); }}
                                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-theme-accent text-white font-black text-xs uppercase tracking-wider shadow hover:opacity-90"
                                >
                                    ✏️ Otvori prozor paketa
                                </button>
                                <button
                                    type="button"
                                    onClick={() => zakljuciPaket(selectedIzlazId)}
                                    className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase shadow"
                                >
                                    🏁 Zaključi
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 🚀 SKOČNI FOKUS PROZOR PAKETA (0 SKROLANJA NA TELEFONU, OSTAJE OTVOREN PO OPCIJI B) */}
                    {selectedIzlazId && paketModalOpen && typeof document !== 'undefined' && createPortal(
                        <div
                            data-testid="pilana-fokus-modal"
                            onClick={(e) => { if (e.target === e.currentTarget) setPaketModalOpen(false); }}
                            className="fixed inset-0 z-[1200] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                        >
                            <div
                                id="package-form-area"
                                data-ds="card"
                                className="bg-theme-card text-theme-text w-full max-w-[480px] max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] rounded-2xl sm:rounded-3xl border-2 border-theme-accent/60 shadow-2xl flex flex-col overflow-hidden"
                                style={legacyCardBg ? { backgroundColor: legacyCardBg } : undefined}
                            >
                                {/* 1. GORNJA FIKSNA TRAKA PAKETA (SHRINK-0) */}
                                <div className="shrink-0 px-3.5 py-2.5 bg-theme-panel border-b border-theme-border flex items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="w-2.5 h-2.5 rounded-full bg-theme-accent animate-pulse shrink-0" />
                                            <span className="text-sm sm:text-base font-black uppercase text-theme-text font-mono truncate">
                                                📦 {selectedIzlazId}
                                            </span>
                                            <span className={`text-[9px] px-2 py-0.5 rounded-full border font-black uppercase ${trenutniPaketZbir.brojStavki === 0 ? 'bg-sky-500/15 text-sky-400 border-sky-500/40' : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'}`}>
                                                {trenutniPaketZbir.brojStavki === 0 ? '✨ Novi' : `${trenutniPaketZbir.brojStavki} st.`}
                                            </span>
                                        </div>
                                        {paketRezim === 'RN' && radniNalog ? (
                                            <div className="text-[10px] font-black uppercase text-purple-400 truncate">
                                                📋 Za nalog: {radniNalog}{aktivnaNormaStavke?.kupac ? ` • ${aktivnaNormaStavke.kupac}` : ''}
                                            </div>
                                        ) : (
                                            <div className="text-[10px] font-black uppercase text-sky-400 truncate">
                                                🆓 Slobodan paket (Bez radnog naloga)
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => zakljuciPaket(selectedIzlazId)}
                                            className="bg-red-600 hover:bg-red-500 text-white px-3 py-2 rounded-xl text-[10px] font-black uppercase shadow transition-all"
                                        >
                                            🏁 Zaključi
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="pilana-fokus-close"
                                            onClick={() => setPaketModalOpen(false)}
                                            aria-label="Zatvori prozor paketa"
                                            className="w-9 h-9 rounded-xl bg-theme-card border border-theme-border text-theme-muted hover:text-white hover:bg-red-600 font-black text-sm flex items-center justify-center transition-colors"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>

                                {/* POTVRDA SNIMANJA BEZ ZATVARANJA PROZORA (OPCIJA B) */}
                                {zadnjaSnimljenaAkcija && (
                                    <div className="shrink-0 px-3.5 py-1.5 bg-emerald-950/60 border-b border-emerald-500/30 flex items-center justify-between text-[10px] font-black text-emerald-300">
                                        <span>✅ Snimljeno: {zadnjaSnimljenaAkcija.tekst}</span>
                                        <span className="font-mono text-emerald-400/80">{zadnjaSnimljenaAkcija.vrijeme}</span>
                                    </div>
                                )}

                                {/* 2. SREDNJI RADNI DIO — JEDNAK IZGLED I PRILAGODLJIV SVAKOM EKRANU BEZ ODSIJECANJA */}
                                <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 flex flex-col gap-2 custom-scrollbar">
                                    {/* IZBOR NAMJENE KOD KREIRANJA NOVOG PAKETA DOK JE AKTIVAN RADNI NALOG: ZA NALOG ILI BEZ NALOGA (SLOBODAN LAGER) */}
                                    {izlazPackageItems.length === 0 && radniNalog && (
                                        <div data-testid="pilana-namjena-switch" className="grid grid-cols-2 gap-1.5 bg-theme-panel p-1 rounded-xl border border-theme-border">
                                            <button
                                                type="button"
                                                data-testid="pilana-namjena-rn"
                                                onClick={() => {
                                                    setPaketRezim('RN');
                                                    setRucnoSlobodanPaket(false);
                                                    const poklapanje = pronadjiStavkuNalogaZaDimenziju(rnStavke, {
                                                        naziv: form.naziv,
                                                        deb: form.debljina,
                                                        sir: form.sirina,
                                                        duz: form.duzina,
                                                    });
                                                    if (poklapanje) {
                                                        setForm(prev => ({
                                                            ...prev,
                                                            rn_stavka_id: poklapanje.id,
                                                            rn_jm: poklapanje.jm,
                                                            jm: poklapanje.jmUnos || prev.jm,
                                                            naruceno: parseFloat(poklapanje.narucenoM3 || 0).toFixed(4),
                                                        }));
                                                    }
                                                }}
                                                className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase truncate transition-all ${paketRezim === 'RN' ? 'bg-purple-600 text-white shadow' : 'text-theme-muted hover:text-theme-text'}`}
                                            >
                                                📋 Za {radniNalog}
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="pilana-namjena-slobodno"
                                                onClick={() => {
                                                    setPaketRezim('SLOBODNO');
                                                    setRucnoSlobodanPaket(true);
                                                    setForm(prev => ({ ...prev, rn_stavka_id: null, naruceno: 0 }));
                                                }}
                                                className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase truncate transition-all ${paketRezim === 'SLOBODNO' ? 'bg-sky-600 text-white shadow' : 'text-theme-muted hover:text-theme-text'}`}
                                            >
                                                🆓 Bez naloga (Lager)
                                            </button>
                                        </div>
                                    )}

                                    {/* BRZI IZBOR STAVKE SA AKTIVNOG NALOGA KOD NOVOG PAKETA (1 KLIK) */}
                                    {izlazPackageItems.length === 0 && paketRezim === 'RN' && radniNalog && rnStavke.length > 0 && (
                                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
                                            <span className="text-[8px] font-black uppercase text-purple-300 shrink-0">Stavke RN:</span>
                                            {rnStavke.map(rs => {
                                                const jeOva = form.rn_stavka_id === rs.id;
                                                return (
                                                    <button
                                                        key={rs.id}
                                                        type="button"
                                                        onClick={() => handleStavkaSelect(rs)}
                                                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[9px] font-black border transition-all ${jeOva ? 'bg-purple-600 text-white border-purple-400' : 'bg-theme-panel text-theme-text border-theme-border hover:border-purple-400'}`}
                                                    >
                                                        {rs.dimenzije !== 'Nema u katalogu' ? `${rs.dimenzije} • ` : ''}{rs.naziv_proizvoda}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* UKUPNO U PAKETU (UNESENA JM + m³) — KOMPAKTNI 1-LINIJSKI PRIKAZ */}
                                    <div data-testid="pilana-package-totals" className="grid grid-cols-2 gap-2 bg-theme-panel p-2 rounded-xl border border-theme-border shadow-inner">
                                        <div className="bg-theme-card/85 px-2.5 py-1.5 rounded-lg border border-theme-border flex items-center justify-between gap-1 min-w-0">
                                            <span className="text-[8px] text-theme-muted uppercase font-black truncate">U paketu:</span>
                                            <span className="text-xs sm:text-sm font-black text-amber-400 font-mono truncate">
                                                {trenutniPaketZbir.unesenoTekst || `0 ${formatirajJmLabel(form.jm)}`}
                                            </span>
                                        </div>
                                        <div className="bg-theme-card/85 px-2.5 py-1.5 rounded-lg border border-theme-border flex items-center justify-between gap-1 min-w-0">
                                            <span className="text-[8px] text-theme-muted uppercase font-black truncate">Kubikaža:</span>
                                            <span className="text-xs sm:text-sm font-black text-emerald-400 font-mono truncate">
                                                {trenutniPaketZbir.ukupnoM3.toFixed(3)} m³
                                            </span>
                                        </div>
                                    </div>

                                    {/* 📋 KOMPAKTNA NORMA NALOGA U JEDNOM REDU (NARUČENO | NAPRAVLJENO | JOŠ FALI) */}
                                    {aktivnaNormaStavke && (
                                        <div
                                            data-testid="pilana-norma-status"
                                            className={`p-2.5 rounded-xl border space-y-1.5 ${
                                                aktivnaNormaStavke.imaViska
                                                    ? 'bg-red-950/25 border-red-500/55'
                                                    : aktivnaNormaStavke.jeGotovo
                                                        ? 'bg-emerald-950/25 border-emerald-500/55'
                                                        : 'bg-amber-950/15 border-amber-500/45'
                                            }`}
                                        >
                                            <div className="grid grid-cols-3 gap-1.5 text-center">
                                                <div className="bg-theme-card/90 px-2 py-1.5 rounded-lg border border-theme-border min-w-0">
                                                    <span className="text-[8px] font-black uppercase text-theme-muted block truncate">Naručeno</span>
                                                    <p className="text-xs sm:text-sm font-black font-mono text-theme-text truncate">
                                                        {formatirajBrojZaJm(aktivnaNormaStavke.narucenoPrikaz, aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)}
                                                    </p>
                                                    {aktivnaNormaStavke.prikazJm !== 'm3' && (
                                                        <span className="text-[9px] font-mono text-theme-muted block truncate">
                                                            {formatBrojBHS(aktivnaNormaStavke.narucenoM3, 3, { minDecimale: 3 })} m³
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="bg-theme-card/90 px-2 py-1.5 rounded-lg border border-emerald-500/30 min-w-0">
                                                    <span className="text-[8px] font-black uppercase text-emerald-400 block truncate">Napravljeno</span>
                                                    <p className="text-xs sm:text-sm font-black font-mono text-emerald-400 truncate">
                                                        {formatirajBrojZaJm(aktivnaNormaStavke.napravljenoPrikaz, aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)}
                                                    </p>
                                                    {aktivnaNormaStavke.prikazJm !== 'm3' && (
                                                        <span className="text-[9px] font-mono text-theme-muted block truncate">
                                                            {formatBrojBHS(aktivnaNormaStavke.napravljenoM3, 3, { minDecimale: 3 })} m³
                                                        </span>
                                                    )}
                                                </div>

                                                <div className={`px-2 py-1.5 rounded-lg border min-w-0 ${
                                                    aktivnaNormaStavke.imaViska
                                                        ? 'bg-red-950/40 border-red-500/60'
                                                        : aktivnaNormaStavke.jeGotovo
                                                            ? 'bg-emerald-950/40 border-emerald-500/60'
                                                            : 'bg-amber-950/35 border-amber-500/60'
                                                }`}>
                                                    <span className={`text-[8px] font-black uppercase block truncate ${
                                                        aktivnaNormaStavke.imaViska ? 'text-red-400' : aktivnaNormaStavke.jeGotovo ? 'text-emerald-400' : 'text-amber-400'
                                                    }`}>
                                                        {aktivnaNormaStavke.imaViska ? '⚠️ Višak' : '⏳ Još fali'}
                                                    </span>
                                                    {aktivnaNormaStavke.imaViska ? (
                                                        <>
                                                            <p className="text-xs sm:text-sm font-black font-mono text-red-400 truncate">
                                                                +{formatirajBrojZaJm(Math.abs(aktivnaNormaStavke.faliPrikaz), aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)}
                                                            </p>
                                                            {aktivnaNormaStavke.prikazJm !== 'm3' && (
                                                                <span className="text-[9px] font-mono text-red-300 block truncate">
                                                                    +{formatBrojBHS(Math.abs(aktivnaNormaStavke.faliM3), 3, { minDecimale: 3 })} m³
                                                                </span>
                                                            )}
                                                        </>
                                                    ) : aktivnaNormaStavke.jeGotovo ? (
                                                        <p className="text-xs sm:text-sm font-black text-emerald-400 truncate">GOTOVO ✅</p>
                                                    ) : (
                                                        <>
                                                            <p className="text-xs sm:text-sm font-black font-mono text-amber-400 truncate">
                                                                {formatirajBrojZaJm(Math.max(0, aktivnaNormaStavke.faliPrikaz), aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)}
                                                            </p>
                                                            {aktivnaNormaStavke.prikazJm !== 'm3' && (
                                                                <span className="text-[9px] font-mono text-amber-200/85 block truncate">
                                                                    {formatBrojBHS(Math.max(0, aktivnaNormaStavke.faliM3), 3, { minDecimale: 3 })} m³
                                                                </span>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="w-full h-1.5 rounded-full bg-theme-card overflow-hidden">
                                                <div
                                                    className={`h-full transition-all duration-300 ${aktivnaNormaStavke.imaViska ? 'bg-red-500' : aktivnaNormaStavke.jeGotovo ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                                    style={{ width: `${Math.min(100, Math.max(0, aktivnaNormaStavke.procenat))}%` }}
                                                />
                                            </div>

                                            {aktivnaNormaStavke.imaLiveUnos && (
                                                <div className="text-[10px] font-black flex flex-wrap items-center justify-between gap-1">
                                                    <span className="text-theme-muted uppercase text-[9px]">Poslije unosa:</span>
                                                    {aktivnaNormaStavke.poslijeFaliM3 < -0.001 ? (
                                                        <span className="text-red-400 font-mono">
                                                            ⚠️ Višak +{formatirajBrojZaJm(Math.abs(aktivnaNormaStavke.poslijeFaliPrikaz), aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)} (+{formatBrojBHS(Math.abs(aktivnaNormaStavke.poslijeFaliM3), 3, { minDecimale: 3 })} m³)
                                                        </span>
                                                    ) : aktivnaNormaStavke.poslijeFaliM3 <= 0.001 ? (
                                                        <span className="text-emerald-400">✅ Norma 100% ispunjena (0 fali)!</span>
                                                    ) : (
                                                        <span className="text-amber-300 font-mono">
                                                            Još će faliti: {formatirajBrojZaJm(aktivnaNormaStavke.poslijeFaliPrikaz, aktivnaNormaStavke.prikazJm)} {formatirajJmLabel(aktivnaNormaStavke.prikazJm)} ({formatBrojBHS(aktivnaNormaStavke.poslijeFaliM3, 3, { minDecimale: 3 })} m³)
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* ✏️ REŽIM RADA: ZA OTVORENI PAKET KOMPAKTNA ZNAČKA + DODAJ/ODUZMI, ZA NOVI PAKET POLJA PROIZVODA I DIMENZIJA */}
                                    {activeEditItem ? (
                                        <div data-testid="pilana-dodaj-oduzmi-panel" className="p-2.5 bg-theme-panel rounded-xl border border-blue-500/45 space-y-2">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-black text-theme-accent font-mono truncate">
                                                        📐 {activeEditItem.debljina}×{activeEditItem.sirina}×{activeEditItem.duzina} cm • <span className="text-emerald-400">{formatBrojBHS(parseFloat(activeEditItem.kolicina_final || 0), 3, { minDecimale: 3 })} m³</span>
                                                    </div>
                                                    <div className="text-[10px] font-bold text-theme-text truncate">
                                                        {activeEditItem.naziv_proizvoda}
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    data-testid="pilana-druga-dim-btn"
                                                    onClick={() => {
                                                        setActiveEditItem(null);
                                                        setUpdateMode('dodaj');
                                                        setForm(prev => ({
                                                            ...prev,
                                                            naziv: '',
                                                            debljina: '',
                                                            sirina: '',
                                                            duzina: '',
                                                            kolicina_ulaz: '',
                                                            rn_stavka_id: null,
                                                            naruceno: 0,
                                                        }));
                                                        setOdabraneOznake([]);
                                                    }}
                                                    className="shrink-0 text-sky-300 hover:text-white text-[9px] font-black uppercase bg-sky-500/15 hover:bg-sky-600 border border-sky-500/35 px-2.5 py-1.5 rounded-lg transition-all"
                                                    title="Dodaj novu drugu dimenziju u isti paket"
                                                >
                                                    + Druga dim.
                                                </button>
                                            </div>

                                            {izlazPackageItems.length > 1 && (
                                                <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-theme-border/60">
                                                    {izlazPackageItems.map((it, idx) => {
                                                        const akt = activeEditItem.id === it.id;
                                                        return (
                                                            <button
                                                                key={it.id}
                                                                type="button"
                                                                onClick={() => aktivirajStavkuZaDodajOduzmi(it, rnStavke, updateMode, false)}
                                                                className={`px-2 py-0.5 rounded-md text-[9px] font-black border transition-all ${akt ? 'bg-blue-600 text-white border-blue-400' : 'bg-theme-card text-theme-muted border-theme-border hover:text-theme-text'}`}
                                                            >
                                                                #{idx + 1}: {it.debljina}×{it.sirina}×{it.duzina}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            <div className="grid grid-cols-2 gap-1.5 bg-theme-card p-1 rounded-xl border border-theme-border">
                                                <button
                                                    type="button"
                                                    data-testid="pilana-mode-dodaj"
                                                    onClick={() => { setUpdateMode('dodaj'); kolicinaInputRef.current?.focus(); }}
                                                    className={`py-2.5 rounded-lg text-[11px] uppercase font-black transition-all ${updateMode === 'dodaj' ? 'bg-emerald-600 text-white shadow' : 'text-theme-muted hover:bg-theme-panel'}`}
                                                >
                                                    ➕ Dodaj na paket
                                                </button>
                                                <button
                                                    type="button"
                                                    data-testid="pilana-mode-oduzmi"
                                                    onClick={() => { setUpdateMode('oduzmi'); kolicinaInputRef.current?.focus(); }}
                                                    className={`py-2.5 rounded-lg text-[11px] uppercase font-black transition-all ${updateMode === 'oduzmi' ? 'bg-red-600 text-white shadow' : 'text-theme-muted hover:bg-theme-panel'}`}
                                                >
                                                    ➖ Oduzmi sa paketa
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {izlazPackageItems.length > 0 && (
                                                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-sky-950/30 border border-sky-500/40 text-[10px]">
                                                    <span className="font-black text-sky-300 uppercase">➕ Nova dimenzija u paket {selectedIzlazId}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => aktivirajStavkuZaDodajOduzmi(izlazPackageItems[0], rnStavke, 'dodaj', true)}
                                                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[9px] font-black uppercase shrink-0"
                                                    >
                                                        ↩ Dodaj / Oduzmi
                                                    </button>
                                                </div>
                                            )}

                                            <div data-ds="product-section" className="relative z-40">
                                                <label className="text-[8px] text-theme-muted uppercase ml-1 block mb-0.5 font-black tracking-widest">Proizvod (cm)</label>
                                                <MasterSearch
                                                    data={katalog}
                                                    poljaZaPretragu={['sifra', 'naziv']}
                                                    value={form.naziv}
                                                    onChange={(val) => setForm(prev => ({ ...prev, naziv: val }))}
                                                    onSelect={(k) => {
                                                        const paketVecSlobodan = izlazPackageItems.length > 0 && (!izlazPackageItems[0]?.rn_id && (!izlazPackageItems[0]?.broj_veze || izlazPackageItems[0]?.broj_veze === 'SLOBODNA_ROBA'));
                                                        const rnMatch = (!rucnoSlobodanPaket && !paketVecSlobodan && radniNalog)
                                                            ? pronadjiStavkuNalogaZaDimenziju(rnStavke, { sifra: k.sifra, naziv: k.naziv, deb: k.visina, sir: k.sirina, duz: k.duzina })
                                                            : null;

                                                        if (!rucnoSlobodanPaket && !paketVecSlobodan && radniNalog) {
                                                            setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                        }

                                                        setForm(prev => ({
                                                            ...prev,
                                                            naziv: k.naziv,
                                                            debljina: k.visina,
                                                            sirina: k.sirina,
                                                            duzina: k.duzina,
                                                            jm: rnMatch?.jmUnos || 'kom',
                                                            rn_jm: rnMatch?.jm || prev.rn_jm || 'm3',
                                                            rn_stavka_id: rnMatch?.id || null,
                                                            naruceno: rnMatch ? parseFloat(rnMatch.narucenoM3 || 0).toFixed(4) : 0,
                                                        }));
                                                        setTimeout(() => kolicinaInputRef.current?.focus(), 80);
                                                    }}
                                                    placeholder="Pronađi proizvod ili unesi naziv..."
                                                    renderItem={(k) => (
                                                        <div>
                                                            <div className="text-theme-text text-xs font-black">{k.visina}x{k.sirina}x{k.duzina} cm | {k.naziv} <span className="text-purple-400 ml-2">(Šifra: {k.sifra})</span></div>
                                                            <div className="text-[10px] text-slate-400 mt-1 uppercase">Kat: {k.kategorija} | Baza: {k.default_jedinica}</div>
                                                        </div>
                                                    )}
                                                />
                                            </div>

                                            <div className="grid grid-cols-3 gap-2">
                                                <DimBox label="Deb (cm)" val={form.debljina} set={v => {
                                                    const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                        ? pronadjiStavkuNalogaZaDimenziju(rnStavke, { naziv: form.naziv, deb: v, sir: form.sirina, duz: form.duzina })
                                                        : null;
                                                    if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && v && form.sirina && form.duzina) {
                                                        setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                    }
                                                    setForm(prev => ({ ...prev, debljina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.narucenoM3 || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                }} disabled={false} />
                                                <DimBox label="Šir (cm)" val={form.sirina} set={v => {
                                                    const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                        ? pronadjiStavkuNalogaZaDimenziju(rnStavke, { naziv: form.naziv, deb: form.debljina, sir: v, duz: form.duzina })
                                                        : null;
                                                    if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && form.debljina && v && form.duzina) {
                                                        setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                    }
                                                    setForm(prev => ({ ...prev, sirina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.narucenoM3 || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                }} disabled={false} />
                                                <DimBox label="Duž (cm)" val={form.duzina} set={v => {
                                                    const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                        ? pronadjiStavkuNalogaZaDimenziju(rnStavke, { naziv: form.naziv, deb: form.debljina, sir: form.sirina, duz: v })
                                                        : null;
                                                    if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && form.debljina && form.sirina && v) {
                                                        setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                    }
                                                    setForm(prev => ({ ...prev, duzina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.narucenoM3 || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                }} disabled={false} />
                                            </div>
                                        </div>
                                    )}

                                    {/* GLAVNI UNOS KOLIČINE + JEDINICA U ISTOM REDU */}
                                    <div>
                                        <div className="flex items-center justify-between mb-1 px-1">
                                            <label className="text-[9px] text-theme-muted uppercase font-black tracking-widest">
                                                {activeEditItem ? (updateMode === 'oduzmi' ? 'Količina za ODUZIMANJE (−)' : 'Količina za DODAVANJE (+)') : 'Količina'}
                                            </label>
                                            {form.kolicina_ulaz && (
                                                <span className="text-[10px] font-black text-emerald-400 font-mono">
                                                    = {livePreracunM3} m³
                                                </span>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-12 gap-2">
                                            <input
                                                ref={kolicinaInputRef}
                                                type="number"
                                                value={form.kolicina_ulaz}
                                                onKeyDown={e => { if (e.key === 'Enter') save(); }}
                                                onChange={e => setForm({ ...form, kolicina_ulaz: e.target.value })}
                                                className={`col-span-8 h-12 px-3 bg-theme-panel border-2 rounded-xl text-2xl text-center font-black transition-all shadow-inner outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${activeEditItem && updateMode === 'oduzmi' ? 'border-red-500/60 text-red-400 focus:border-red-500 placeholder:text-red-400/30' : 'border-theme-accent/55 text-theme-accent focus:border-theme-accent placeholder:text-theme-accent/30'}`}
                                                placeholder="0"
                                            />
                                            <select
                                                value={form.jm}
                                                onChange={e => setForm({ ...form, jm: e.target.value })}
                                                className="col-span-4 h-12 bg-theme-panel rounded-xl text-theme-text font-black outline-none border border-theme-border focus:border-theme-accent text-base uppercase px-2.5 cursor-pointer shadow-inner text-center"
                                            >
                                                <option value="kom">kom</option>
                                                <option value="m3">m³</option>
                                                <option value="m2">m²</option>
                                                <option value="m1">m1</option>
                                            </select>
                                        </div>
                                    </div>

                                    {/* KOMPAKTNE OZNAKE */}
                                    {dostupneOznake.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5 bg-theme-panel px-2.5 py-2 rounded-xl border border-theme-border">
                                            <span className="text-[8px] text-theme-muted uppercase font-black mr-1">Oznake:</span>
                                            {dostupneOznake.map(o => {
                                                const isSelected = odabraneOznake.includes(o);
                                                return (
                                                    <button
                                                        key={o}
                                                        type="button"
                                                        onClick={() => toggleOznaka(o)}
                                                        className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all border ${isSelected ? 'bg-amber-600 border-amber-400 text-white shadow' : 'bg-theme-card border-theme-border text-theme-muted hover:text-theme-text'}`}
                                                    >
                                                        {isSelected ? '✓ ' : '+ '} {o}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* SKLOPIVI PREGLED STAVKI U PAKETU (ZA PRINT / BRISANJE PO POTREBI BEZ ZAUZIMANJA EKRANA) */}
                                    {izlazPackageItems.length > 0 && (
                                        <div className="border border-theme-border rounded-xl overflow-hidden bg-theme-panel/60">
                                            <button
                                                type="button"
                                                onClick={() => setPrikaziStavkeUPaketu(v => !v)}
                                                className="w-full px-3 py-1.5 flex items-center justify-between text-[10px] font-black uppercase text-theme-muted hover:text-theme-text"
                                            >
                                                <span>📦 Stavke u paketu ({izlazPackageItems.length}) • Print / Brisanje</span>
                                                <span>{prikaziStavkeUPaketu ? '▲ Sakrij' : '▼ Prikaži'}</span>
                                            </button>
                                            {prikaziStavkeUPaketu && (
                                                <div className="p-2 space-y-1.5 max-h-40 overflow-y-auto border-t border-theme-border custom-scrollbar">
                                                    {izlazPackageItems.map(item => (
                                                        <div
                                                            key={item.id}
                                                            onClick={() => aktivirajStavkuZaDodajOduzmi(item, rnStavke, 'dodaj', true)}
                                                            className={`p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${activeEditItem?.id === item.id ? 'border-blue-500 bg-blue-950/20' : 'border-theme-border bg-theme-card'}`}
                                                        >
                                                            <div className="min-w-0">
                                                                <div className="text-xs font-black text-theme-accent font-mono">{item.debljina}×{item.sirina}×{item.duzina} cm</div>
                                                                <div className="text-[10px] font-bold text-theme-text truncate">{item.naziv_proizvoda}</div>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <div className="text-right mr-1">
                                                                    <div className="text-xs font-black text-emerald-400 font-mono">{item.kolicina_final} m³</div>
                                                                    <div className="text-[9px] text-theme-muted">{item.kolicina_ulaz} {item.jm}</div>
                                                                </div>
                                                                <button type="button" onClick={(e) => { e.stopPropagation(); const rnItem = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : 'SLOBODNA_ROBA'); printDeklaracijaPaketa(item.paket_id, [item], rnItem); }} className="px-2 py-1.5 rounded-lg bg-blue-600/20 text-blue-400 hover:bg-blue-600 hover:text-white text-[10px] font-black border border-blue-500/30" title="Print etikete">🖨️</button>
                                                                <button type="button" onClick={(e) => obrisiStavkuIzPaketa(item, e)} className="px-2 py-1.5 rounded-lg bg-red-900/30 text-red-400 hover:bg-red-600 hover:text-white text-[10px] font-black border border-red-500/30" title="Obriši stavku">🗑️</button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* 3. FIKSNO DNO SA GLAVNIM DUGMETOM — UVIJEK VIDLJIVO BEZ SKROLANJA (SHRINK-0) */}
                                <div className="shrink-0 p-3 bg-theme-panel border-t border-theme-border">
                                    <button
                                        type="button"
                                        onClick={save}
                                        data-ds="primary-btn"
                                        className={`w-full py-4 text-white font-black rounded-2xl uppercase shadow-xl active:scale-[0.99] transition-all text-xs sm:text-sm tracking-widest ${activeEditItem ? (updateMode === 'oduzmi' ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500') : 'bg-theme-accent hover:opacity-95'}`}
                                    >
                                        {activeEditItem ? (updateMode === 'oduzmi' ? `➖ ODUZMI SA PAKETA ${selectedIzlazId}` : `➕ DODAJ NA PAKET ${selectedIzlazId}`) : `➕ DODAJ U PAKET ${selectedIzlazId}`}
                                    </button>
                                </div>
                            </div>
                        </div>,
                        document.body
                    )}
                </div>
            </div>

            <SaaS_DnevnikMasine modul="Pilana" header={header} user={user} saas={saas} updatePolje={updatePolje} toggleVelicina={toggleVelicinaPolja} spremiDimenzije={spremiDimenzije} handleDragStart={handleDragStart} handleDragEnter={handleDragEnter} handleDrop={handleDrop} prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />
            {isScanning && <ScannerOverlay onScan={(text) => { if (scanTarget === 'nalog') handleNalogSelect(text); else handleIzlazInput(text, true); setIsScanning(false); }} onClose={() => setIsScanning(false)} />}
        </div>
    );
}
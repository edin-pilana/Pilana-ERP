"use client";
import { supabase } from './supabaseClient';
import { toast } from 'sonner';

const QUEUE_STORAGE_KEY = 'pilana_erp_offline_queue_v1';

export function ucitajOfflineRed() {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function sacuvajOfflineRed(lista) {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(lista));
        window.dispatchEvent(new CustomEvent('offline_queue_updated', { detail: lista }));
    } catch (e) {}
}

export function daLiJeOffline() {
    if (typeof navigator === 'undefined') return false;
    return navigator.onLine === false;
}

export function daLiJeMreznaGreska(error) {
    if (!error) return false;
    const msg = String(error.message || error || '').toLowerCase();
    return (
        daLiJeOffline() ||
        msg.includes('failed to fetch') ||
        msg.includes('networkerror') ||
        msg.includes('network request failed') ||
        msg.includes('load failed') ||
        msg.includes('fetch failed') ||
        msg.includes('err_internet_disconnected')
    );
}

/**
 * Dodaje operaciju iz hale/placa u lokalni red čekanja kad nestane interneta ili Wi-Fi signala.
 * Podržani tipovi:
 * - 'PRIJEM_TRUPAC_UPSERT'
 * - 'PROREZ_TRUPAC'
 * - 'PILANA_PAKET_INSERT'
 * - 'PILANA_PAKET_UPDATE'
 * - 'DORADA_PAKET_INSERT'
 * - 'DORADA_PAKET_UPDATE'
 */
export function dodajUOfflineRed(stavka) {
    const lista = ucitajOfflineRed();
    const zapis = {
        queueId: `OFF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        ...stavka,
    };
    const nova = [...lista, zapis];
    sacuvajOfflineRed(nova);
    toast.warning(`📶 Nema Wi-Fi signala — "${zapis.opis || zapis.tip}" je sačuvano na uređaju i automatski će se upisati u bazu čim se veza vrati!`);
    return zapis;
}

export function ukloniIzOfflineReda(queueId) {
    const lista = ucitajOfflineRed().filter((x) => x.queueId !== queueId);
    sacuvajOfflineRed(lista);
    return lista;
}

let syncInProgress = false;

/**
 * Pokušava sinhronizovati sve stavke iz offline reda po FIFO redoslijedu čim se konekcija vrati.
 */
export async function sinhronizujOfflineRed({ silentIfEmpty = true } = {}) {
    if (typeof window === 'undefined' || syncInProgress) return { synced: 0, remaining: ucitajOfflineRed().length };
    if (daLiJeOffline()) return { synced: 0, remaining: ucitajOfflineRed().length };

    const lista = ucitajOfflineRed();
    if (lista.length === 0) {
        if (!silentIfEmpty) toast.info('Offline red je prazan — svi unosi iz pogona su sinhronizovani! ✅');
        return { synced: 0, remaining: 0 };
    }

    syncInProgress = true;
    let synced = 0;
    const preostalo = [];

    try {
        for (const item of lista) {
            try {
                if (item.tip === 'PRIJEM_TRUPAC_UPSERT') {
                    const { trupacData } = item.data || {};
                    const { error } = await supabase.from('trupci').upsert([trupacData]);
                    if (error && daLiJeMreznaGreska(error)) {
                        preostalo.push(item);
                        continue;
                    }
                    synced++;
                } else if (item.tip === 'PROREZ_TRUPAC') {
                    const { logPayload } = item.data || {};
                    const { error: e1 } = await supabase
                        .from('trupci')
                        .update({ status: 'prorezano' })
                        .eq('id', logPayload.trupac_id)
                        .eq('status', 'na_lageru');
                    if (e1 && daLiJeMreznaGreska(e1)) {
                        preostalo.push(item);
                        continue;
                    }
                    const { error: e2 } = await supabase.from('prorez_log').insert([logPayload]);
                    if (e2 && daLiJeMreznaGreska(e2)) {
                        preostalo.push(item);
                        continue;
                    }
                    synced++;
                } else if (item.tip === 'PILANA_PAKET_INSERT' || item.tip === 'DORADA_PAKET_INSERT') {
                    const { payload } = item.data || {};
                    const { error } = await supabase.from('paketi').insert([payload]);
                    if (error && daLiJeMreznaGreska(error)) {
                        preostalo.push(item);
                        continue;
                    }
                    synced++;
                } else if (item.tip === 'PILANA_PAKET_UPDATE' || item.tip === 'DORADA_PAKET_UPDATE') {
                    const { rowId, updateFields } = item.data || {};
                    if (rowId && updateFields) {
                        const { error } = await supabase.from('paketi').update(updateFields).eq('id', rowId);
                        if (error && daLiJeMreznaGreska(error)) {
                            preostalo.push(item);
                            continue;
                        }
                    }
                    synced++;
                }
            } catch (err) {
                if (daLiJeMreznaGreska(err)) preostalo.push(item);
            }
        }

        sacuvajOfflineRed(preostalo);
        if (synced > 0) {
            toast.success(`🔄 Wi-Fi vraćen — sinhronizovano ${synced} offline unosa iz pogona u bazu!`);
            window.dispatchEvent(new CustomEvent('offline_sync_completed', { detail: { synced, remaining: preostalo.length } }));
        }
    } finally {
        syncInProgress = false;
    }

    return { synced, remaining: preostalo.length };
}

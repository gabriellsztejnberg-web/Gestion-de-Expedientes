import React, { useState } from 'react';
import { Sidebar } from '../components/Sidebar';
import { db, auth } from '../firebase';
import { collection, getDocs, writeBatch, doc } from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';
import { SelectiveBackupRestore, sanitizeForFirestore, sanitizeDocId } from '../components/SelectiveBackupRestore';

const COLLECTIONS = [
  'expedientes',
  'movimientos',
  'mails',
  'mois',
  'usuarios',
  'auditores',
  'inspecciones',
  'asistencia',
  'planes',
  'empresas_derrames',
  'control_derrames'
];

export const Configuracion: React.FC = () => {
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [showConfirmExport, setShowConfirmExport] = useState(false);
  const [showConfirmTotalImport, setShowConfirmTotalImport] = useState(false);
  const [selectedImportFile, setSelectedImportFile] = useState<File | null>(null);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error' | 'info'; title: string; desc: string } | null>(null);

  const [counts, setCounts] = useState<Record<string, number>>({});
  const [isChecking, setIsChecking] = useState(false);

  const ensureAuth = async () => {
    try {
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }
    } catch (e) {
      // Continuar incluso si no está habilitado
    }
  };

  const checkCounts = async () => {
    setIsChecking(true);
    await ensureAuth();
    const newCounts: Record<string, number> = {};
    for (const col of COLLECTIONS) {
      try {
        const snap = await getDocs(collection(db, col));
        newCounts[col] = snap.size;
      } catch (e) {
        newCounts[col] = -1;
      }
    }
    setCounts(newCounts);
    setIsChecking(false);
  };

  const executeExport = async () => {
    setShowConfirmExport(false);
    setIsExporting(true);
    await ensureAuth();

    try {
      const backupData: Record<string, any[]> = {};

      for (const colName of COLLECTIONS) {
        const snap = await getDocs(collection(db, colName));
        backupData[colName] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      }

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_dpam_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      setToastMessage({
        type: 'success',
        title: 'Respaldo Generado',
        desc: 'El archivo de respaldo fue descargado exitosamente en tu equipo.'
      });
    } catch (error: any) {
      console.error(error);
      setToastMessage({
        type: 'error',
        title: 'Error de Exportación',
        desc: error?.message || 'No se pudo generar el archivo de respaldo.'
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedImportFile(file);
    setShowConfirmTotalImport(true);
    e.target.value = '';
  };

  const executeTotalImport = async () => {
    if (!selectedImportFile) return;
    setShowConfirmTotalImport(false);
    setIsImporting(true);
    setImportProgress('Leyendo archivo de respaldo...');
    await ensureAuth();

    try {
      const text = await selectedImportFile.text();
      const cleanText = text.replace(/^\uFEFF/, '').trim();
      const data = JSON.parse(cleanText);
      
      let collectionsRestored = 0;
      let totalRecordsRestored = 0;

      for (const colName of COLLECTIONS) {
        const rawItems = data[colName];
        if (rawItems && (Array.isArray(rawItems) || typeof rawItems === 'object')) {
          setImportProgress(`Restaurando colección: ${colName.toUpperCase()}...`);
          
          const items: any[] = Array.isArray(rawItems) 
            ? rawItems 
            : Object.entries(rawItems).map(([id, val]: [string, any]) => ({ id: val?.id || id, ...(typeof val === 'object' ? val : {}) }));

          let batch = writeBatch(db);
          let count = 0;

          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const rawId = item?.id ?? item?._id ?? item?.uid;
            const targetId = sanitizeDocId(rawId, `${colName}_${Date.now()}_${i}`);
            const { id: _, ...rest } = item;
            const cleanData = sanitizeForFirestore(rest);

            const docRef = doc(db, colName, targetId);
            batch.set(docRef, cleanData);
            count++;
            totalRecordsRestored++;

            if (count === 400) {
              await batch.commit();
              batch = writeBatch(db);
              count = 0;
            }
          }
          if (count > 0) {
            await batch.commit();
          }
          collectionsRestored++;
        }
      }

      setToastMessage({
        type: 'success',
        title: 'Restauración Total Completada',
        desc: `Se restauraron ${totalRecordsRestored} registros a través de ${collectionsRestored} colecciones.`
      });
      await checkCounts();
    } catch (err: any) {
      console.error(err);
      setToastMessage({
        type: 'error',
        title: 'Fallo al Restaurar Base Completa',
        desc: `Error: ${err.message || 'El archivo no contiene un formato de respaldo válido.'}`
      });
    } finally {
      setIsImporting(false);
      setImportProgress('');
      setSelectedImportFile(null);
    }
  };

  return (
    <div className="flex h-screen w-full bg-background-light dark:bg-background-dark overflow-hidden">
      <Sidebar activePage="configuracion" />
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        <main className="flex-1 p-6 md:p-10 overflow-y-auto">
          <div className="max-w-5xl mx-auto flex flex-col gap-8">
            
            {/* Encabezado */}
            <div>
              <h1 className="text-slate-900 dark:text-white text-3xl font-black uppercase tracking-tight flex items-center gap-2">
                <span className="material-symbols-outlined text-3xl text-primary">settings_backup_restore</span>
                Mantenimiento y Respaldo de Datos
              </h1>
              <p className="text-slate-500 dark:text-slate-400 font-bold text-xs uppercase tracking-widest mt-1">
                Herramientas seguras de respaldo, restauración selectiva y auditoría
              </p>
            </div>

            {/* Toast Notifications in-app (evita alerts) */}
            {toastMessage && (
              <div
                className={`p-4 rounded-2xl text-xs flex items-start gap-3 border shadow-sm animate-in fade-in duration-200 ${
                  toastMessage.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : toastMessage.type === 'error'
                    ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800'
                    : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                }`}
              >
                <span className="material-symbols-outlined text-xl shrink-0">
                  {toastMessage.type === 'success' ? 'check_circle' : toastMessage.type === 'error' ? 'error' : 'info'}
                </span>
                <div className="flex-1">
                  <h5 className="font-black uppercase">{toastMessage.title}</h5>
                  <p className="mt-0.5 leading-relaxed">{toastMessage.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setToastMessage(null)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </button>
              </div>
            )}

            {/* SECCIÓN 1: HERRAMIENTA DESTACADA - RECUPERACIÓN SELECTIVA */}
            <div>
              <SelectiveBackupRestore />
            </div>

            {/* SECCIÓN 2: AUDITORÍA Y ESTADO ACTUAL */}
            <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-6">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase">
                    Estado en Vivo de la Base de Datos
                  </h3>
                  <p className="text-xs text-slate-400">Recuento actual de documentos por colección</p>
                </div>
                <button 
                  onClick={checkCounts}
                  disabled={isChecking}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl text-xs font-bold uppercase transition-all flex items-center gap-2"
                >
                  <span className={`material-symbols-outlined text-base ${isChecking ? 'animate-spin text-primary' : ''}`}>
                    sync
                  </span>
                  {isChecking ? 'Verificando...' : 'Actualizar Cantidades'}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {COLLECTIONS.map(col => {
                  const n = counts[col];
                  return (
                    <div key={col} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800">
                      <p className="text-[10px] font-bold uppercase text-slate-400 truncate mb-1" title={col}>
                        {col}
                      </p>
                      <p className={`text-xl font-black ${n === undefined ? 'text-slate-300' : n > 0 ? 'text-primary' : n === 0 ? 'text-slate-400' : 'text-red-500'}`}>
                        {n === undefined ? '—' : n === -1 ? 'Err' : n}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SECCIÓN 3: EXPORTACIÓN Y RESTAURACIÓN COMPLETA */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Card Exportar Respaldo Semanal */}
              <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="size-12 bg-blue-100 dark:bg-blue-900/30 text-blue-600 rounded-xl flex items-center justify-center mb-4">
                    <span className="material-symbols-outlined text-2xl">cloud_download</span>
                  </div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase mb-1">
                    Descargar Respaldo Completo (.json)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                    Exporta toda la base de datos (expedientes, movimientos, empresas, planes, auditores, inspecciones).
                    Se recomienda realizar esta descarga todos los viernes.
                  </p>
                </div>

                <button 
                  onClick={() => setShowConfirmExport(true)}
                  disabled={isExporting}
                  className="w-full py-3.5 bg-primary text-white text-xs font-black uppercase tracking-wider rounded-xl shadow-md hover:bg-blue-600 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isExporting ? (
                    <>
                      <span className="material-symbols-outlined animate-spin text-base">sync</span>
                      Generando archivo...
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">download</span>
                      Descargar Backup Ahora
                    </>
                  )}
                </button>
              </div>

              {/* Card Importar Completo (con advertencia clara) */}
              <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="size-12 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-xl flex items-center justify-center mb-4">
                    <span className="material-symbols-outlined text-2xl">warning</span>
                  </div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase mb-1">
                    Restauración Total de Toda la Base
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
                    Restaura todas las colecciones desde un archivo de respaldo.
                  </p>
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 mb-6">
                    <strong>¡Atención!</strong> Si solo perdiste un expediente de hace 2 semanas, <strong>NO uses esta opción</strong> porque sobrescribirás los datos de las últimas dos semanas. Usa la <em>Recuperación Selectiva</em> de arriba.
                  </div>
                </div>

                <div>
                  <input 
                    type="file" 
                    accept=".json" 
                    onChange={handleImportFileSelected}
                    disabled={isImporting}
                    className="hidden" 
                    id="total-import-input"
                  />
                  <label 
                    htmlFor="total-import-input"
                    className={`w-full py-3.5 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-all ${isImporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    <span className="material-symbols-outlined text-slate-400 text-base">upload_file</span>
                    <span className="text-xs font-black uppercase text-slate-600 dark:text-slate-300">
                      {isImporting ? 'Restaurando...' : 'Seleccionar Archivo para Restauración Total'}
                    </span>
                  </label>

                  {isImporting && (
                    <div className="mt-3 text-center">
                      <p className="text-[11px] font-bold text-amber-600 animate-pulse">{importProgress}</p>
                    </div>
                  )}
                </div>
              </div>

            </div>

          </div>
        </main>
      </div>

      {/* Modal Confirmación Exportar (reemplazo seguro de window.confirm) */}
      {showConfirmExport && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 flex flex-col gap-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 text-blue-600">
              <span className="material-symbols-outlined text-3xl">cloud_download</span>
              <h4 className="text-base font-black text-slate-900 dark:text-white uppercase">
                Descargar Respaldo Completo
              </h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Se compilarán todos los datos del sistema en un archivo JSON descargable en tu navegador.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmExport(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeExport}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-blue-600 text-white text-xs font-black uppercase shadow-sm"
              >
                Confirmar y Descargar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmación Importación Total (reemplazo seguro de window.confirm) */}
      {showConfirmTotalImport && selectedImportFile && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-900 shadow-2xl max-w-lg w-full p-6 flex flex-col gap-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 text-red-600">
              <span className="material-symbols-outlined text-3xl">warning</span>
              <h4 className="text-base font-black text-slate-900 dark:text-white uppercase">
                Confirmar Restauración Total de la Base
              </h4>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <p>
                Estás a punto de restaurar <strong>toda la base de datos</strong> desde el archivo:
              </p>
              <div className="font-mono text-xs p-2 bg-slate-100 dark:bg-slate-800 rounded font-bold text-slate-800 dark:text-slate-200">
                {selectedImportFile.name}
              </div>
              <p className="text-red-600 dark:text-red-400 font-bold">
                ⚠️ Si solo necesitas recuperar un expediente que fue eliminado por error hace dos semanas, debes cancelar y utilizar la "Recuperación Selectiva" para no sobreescribir ni perder el trabajo realizado en estos últimos 14 días.
              </p>
            </div>
            <div className="flex justify-end gap-3 pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowConfirmTotalImport(false);
                  setSelectedImportFile(null);
                }}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancelar (Recomendado si solo perdiste un caso)
              </button>
              <button
                type="button"
                onClick={executeTotalImport}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black uppercase shadow-sm"
              >
                Sobrescribir Toda la Base
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

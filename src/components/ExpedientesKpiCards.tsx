import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Case, PrioridadExpediente, getEffectivePriority } from '../types';

export { getEffectivePriority };

interface ExpedientesKpiCardsProps {
  cases: Case[];
  activeAnexo?: string; // Anexo actualmente seleccionado en Planes (o 'general')
  className?: string;
}

export const ExpedientesKpiCards: React.FC<ExpedientesKpiCardsProps> = ({
  cases,
  activeAnexo = 'general',
  className = ''
}) => {
  const navigate = useNavigate();
  const [scope, setScope] = useState<'contextual' | 'all'>('contextual');
  const [isExpanded, setIsExpanded] = useState(true);

  // Determinar los expedientes a evaluar según el scope
  const targetCases = useMemo(() => {
    if (scope === 'contextual' && activeAnexo && activeAnexo !== 'general') {
      return cases.filter(c => {
        const cat = (c.categoria || '').toLowerCase();
        return cat === activeAnexo.toLowerCase();
      });
    }
    return cases;
  }, [cases, activeAnexo, scope]);

  // Cálculos de KPIs
  const stats = useMemo(() => {
    const total = targetCases.length;
    
    // Expedientes activos (no guardados en archivo ni derivados por pase externo)
    const activos = targetCases.filter(c => c.instancia !== 'guarda' && c.instancia !== 'pase');
    
    // En análisis técnico / revisión
    const enAnalisis = targetCases.filter(c => 
      c.instancia === 'analisis' || c.instancia === 'analisis_ok'
    );
    
    // Observados (con planilla de observación o en estado obs)
    const observados = targetCases.filter(c => 
      c.instancia === 'obs' || !!c.fechaPlanillaObs
    );
    
    // Fase Resolutiva (Proyecto Disposición, Encuesta / Inspección o Notificación)
    const enResolucion = targetCases.filter(c => 
      c.instancia === 'p_dispo' || c.instancia === 'notificacion' || c.instancia === 'p_insp'
    );
    
    // En Buzón Grupal (esperando asignación)
    const enBuzon = targetCases.filter(c => 
      c.asignadoA === 'buzon' && c.instancia !== 'guarda' && c.instancia !== 'pase'
    );
    
    // Prioridad Urgente o Demorados (+30 días)
    const urgentes = targetCases.filter(c => {
      if (c.instancia === 'guarda') return false;
      const prio = getEffectivePriority(c);
      return prio === 'urgente';
    });

    const guardas = targetCases.filter(c => c.instancia === 'guarda');
    const pases = targetCases.filter(c => c.instancia === 'pase');

    return {
      total,
      activosCount: activos.length,
      enAnalisisCount: enAnalisis.length,
      observadosCount: observados.length,
      enResolucionCount: enResolucion.length,
      enBuzonCount: enBuzon.length,
      urgentesCount: urgentes.length,
      guardasCount: guardas.length,
      pasesCount: pases.length
    };
  }, [targetCases]);

  const hasSpecificAnexo = activeAnexo && activeAnexo !== 'general';

  // Navegar a expedientes con filtro
  const handleNavigate = (queryParam: string) => {
    navigate(`/expedientes?${queryParam}`);
  };

  return (
    <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden mb-6 ${className}`}>
      {/* Header del bloque de KPIs */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/40">
        <div className="flex items-center gap-3">
          <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">fact_check</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Indicadores de Expedientes en Trámite
              </h2>
              {hasSpecificAnexo && scope === 'contextual' && (
                <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-primary/10 text-primary border border-primary/20">
                  {activeAnexo.toUpperCase().replace('_', ' ')}
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tight">
              Control de estado de actuaciones y carga de trabajo en DPAM
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Alternar alcance cuando hay un anexo activo */}
          {hasSpecificAnexo && (
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[10px] font-bold uppercase">
              <button
                type="button"
                onClick={() => setScope('contextual')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  scope === 'contextual'
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Este Anexo
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  scope === 'all'
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Todos ({cases.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => navigate('/expedientes')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
            title="Ir al listado completo de Expedientes"
          >
            <span>Ver Sábana</span>
            <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded transition-colors"
            title={isExpanded ? 'Minimizar KPIs' : 'Expandir KPIs'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {isExpanded ? 'expand_less' : 'expand_more'}
            </span>
          </button>
        </div>
      </div>

      {/* Grid de Tarjetas KPI */}
      {isExpanded && (
        <div className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {/* KPI 1: Total Activos */}
            <div
              onClick={() => handleNavigate(hasSpecificAnexo && scope === 'contextual' ? `categoria=${activeAnexo}` : '')}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-blue-300 dark:hover:border-blue-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para ver expedientes activos en la sábana"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  En Trámite
                </span>
                <div className="size-7 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">folder_open</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-slate-900 dark:text-white leading-none">
                  {stats.activosCount}
                </span>
                <span className="text-[9px] font-bold text-slate-400">
                  de {stats.total} tot.
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                <span>Activos en DPAM</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>

            {/* KPI 2: En Análisis */}
            <div
              onClick={() => handleNavigate(`instancia=analisis${hasSpecificAnexo && scope === 'contextual' ? `&categoria=${activeAnexo}` : ''}`)}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para filtrar expedientes en análisis"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Análisis Técnico
                </span>
                <div className="size-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">rule</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 leading-none">
                  {stats.enAnalisisCount}
                </span>
                <span className="text-[9px] font-bold text-emerald-600/70">
                  {stats.activosCount > 0 ? Math.round((stats.enAnalisisCount / stats.activosCount) * 100) : 0}% act.
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                <span>En evaluación</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>

            {/* KPI 3: Observados */}
            <div
              onClick={() => handleNavigate(`instancia=obs${hasSpecificAnexo && scope === 'contextual' ? `&categoria=${activeAnexo}` : ''}`)}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-red-50/50 dark:hover:bg-red-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-red-300 dark:hover:border-red-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para ver expedientes observados / con observaciones pendientes"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Observados
                </span>
                <div className="size-7 rounded-lg bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">report_problem</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-red-600 dark:text-red-400 leading-none">
                  {stats.observadosCount}
                </span>
                <span className={`text-[9px] font-bold ${stats.observadosCount > 0 ? 'text-red-500 font-black' : 'text-slate-400'}`}>
                  {stats.observadosCount > 0 ? '¡Atención!' : 'Sin pendientes'}
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors">
                <span>Planilla emitida</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>

            {/* KPI 4: Fase Resolutiva / P. Dispo */}
            <div
              onClick={() => handleNavigate(`instancia=p_dispo${hasSpecificAnexo && scope === 'contextual' ? `&categoria=${activeAnexo}` : ''}`)}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-purple-50/50 dark:hover:bg-purple-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-purple-300 dark:hover:border-purple-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para ver expedientes en proyecto de disposición y notificación"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Fase Resolutiva
                </span>
                <div className="size-7 rounded-lg bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">gavel</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-purple-600 dark:text-purple-400 leading-none">
                  {stats.enResolucionCount}
                </span>
                <span className="text-[9px] font-bold text-purple-600/70">
                  Dispo / Notif.
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                <span>Cierre y firma</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>

            {/* KPI 5: Buzón Grupal */}
            <div
              onClick={() => handleNavigate(`tab=grupal${hasSpecificAnexo && scope === 'contextual' ? `&categoria=${activeAnexo}` : ''}`)}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-amber-50/50 dark:hover:bg-amber-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para ver expedientes en buzón grupal pendientes de asignación"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Buzón Grupal
                </span>
                <div className="size-7 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">inbox</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-amber-600 dark:text-amber-400 leading-none">
                  {stats.enBuzonCount}
                </span>
                <span className="text-[9px] font-bold text-amber-600/70">
                  Sin asignar
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                <span>Tomar tarea</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>

            {/* KPI 6: Prioridad Urgente */}
            <div
              onClick={() => handleNavigate(`prioridad=urgente${hasSpecificAnexo && scope === 'contextual' ? `&categoria=${activeAnexo}` : ''}`)}
              className="bg-slate-50 dark:bg-slate-800/60 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-rose-300 dark:hover:border-rose-700 transition-all cursor-pointer group flex flex-col justify-between shadow-xs"
              title="Click para ver expedientes urgentes o demorados"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Urgentes / Críticos
                </span>
                <div className="size-7 rounded-lg bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[16px]">priority_high</span>
                </div>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-black text-rose-600 dark:text-rose-400 leading-none">
                  {stats.urgentesCount}
                </span>
                <span className="text-[9px] font-bold text-rose-600/70">
                  Prioridad máx.
                </span>
              </div>
              <div className="mt-2 text-[9px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                <span>Acción rápida</span>
                <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              </div>
            </div>
          </div>

          {/* Barra de Distribución y Resumen */}
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Distribución Operativa:
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-full bg-emerald-500"></span>
                Análisis: {stats.enAnalisisCount}
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-full bg-red-500"></span>
                Observados: {stats.observadosCount}
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-full bg-purple-500"></span>
                Resolutivos: {stats.enResolucionCount}
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-full bg-amber-500"></span>
                Buzón: {stats.enBuzonCount}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[9px] font-bold uppercase text-slate-400">
                Pases Externos: {stats.pasesCount} | En Guarda: {stats.guardasCount}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

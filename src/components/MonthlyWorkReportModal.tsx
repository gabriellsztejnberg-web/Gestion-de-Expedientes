import React, { useState, useMemo } from 'react';
import { Case, InstanciaId, TimelineEvent } from '../types';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';

interface MonthlyWorkReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  allEvents: TimelineEvent[];
  cases: Case[];
  defaultReferenceDate: string; // YYYY-MM-DD
}

interface MonthlyWorkRow {
  expedienteId: string;
  empresa: string;
  numero: string;
  estadoId: InstanciaId;
  estadoLabel: string;
  ordenanza: string;
  tipoTramite: string;
}

const INSTANCIA_LABELS: Record<InstanciaId, string> = {
  analisis: 'Análisis',
  analisis_ok: 'Análisis Satisfactorio',
  obs: 'Observado',
  notificacion: 'Notificación',
  p_insp: 'Encuesta',
  p_dispo: 'P. Disposición',
  pase: 'Pase Externo',
  guarda: 'Guarda Temporal',
};

const getLocalDateKey = (isoOrDate?: string | null): string | null => {
  if (!isoOrDate) return null;
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dt = new Date(trimmed);
  if (isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatDateArg = (ymd: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
};

const getLast30DaysRange = (refYmd: string): { start: string; end: string } => {
  const [y, m, d] = refYmd.split('-').map(Number);
  const end = new Date(y, (m || 1) - 1, d || 1);
  const start = new Date(end);
  start.setDate(start.getDate() - 30);
  const sy = start.getFullYear();
  const sm = String(start.getMonth() + 1).padStart(2, '0');
  const sd = String(start.getDate()).padStart(2, '0');
  return { start: `${sy}-${sm}-${sd}`, end: refYmd };
};

export const MonthlyWorkReportModal: React.FC<MonthlyWorkReportModalProps> = ({
  isOpen,
  onClose,
  allEvents,
  cases,
  defaultReferenceDate,
}) => {
  const refDate = defaultReferenceDate || new Date().toISOString().split('T')[0];
  const defaultRange = useMemo(() => getLast30DaysRange(refDate), [refDate]);

  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);
  const [searchTerm, setSearchTerm] = useState('');
  const [estadoFilter, setEstadoFilter] = useState<string>('todos');
  const [isExporting, setIsExporting] = useState<'excel' | 'pdf' | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      const range = getLast30DaysRange(refDate);
      setStartDate(range.start);
      setEndDate(range.end);
      setSearchTerm('');
      setEstadoFilter('todos');
    }
  }, [isOpen, refDate]);

  const applyPreset = (preset: 'last_30' | 'current_month' | 'prev_month') => {
    const [y, m] = refDate.split('-').map(Number);
    if (preset === 'last_30') {
      const r = getLast30DaysRange(refDate);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'current_month') {
      const lastDay = new Date(y, m, 0).getDate();
      setStartDate(`${y}-${String(m).padStart(2, '0')}-01`);
      setEndDate(`${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'prev_month') {
      const prev = new Date(y, m - 2, 1);
      const py = prev.getFullYear();
      const pm = prev.getMonth() + 1;
      const lastDay = new Date(py, pm, 0).getDate();
      setStartDate(`${py}-${String(pm).padStart(2, '0')}-01`);
      setEndDate(`${py}-${String(pm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    }
  };

  const effectiveStart = startDate <= endDate ? startDate : endDate;
  const effectiveEnd = startDate <= endDate ? endDate : startDate;

  const rows = useMemo<MonthlyWorkRow[]>(() => {
    if (!effectiveStart || !effectiveEnd) return [];

    // Identificar expedientes con al menos un movimiento en el período
    const activeCaseIdsFromEvents = new Set<string>();
    for (const ev of allEvents) {
      if (!ev.expedienteId || ['MAILS_GENERAL', 'MOIS_GENERAL', 'SIN_EXPEDIENTE'].includes(ev.expedienteId)) {
        continue;
      }
      const key = getLocalDateKey(ev.fecha);
      if (key && key >= effectiveStart && key <= effectiveEnd) {
        activeCaseIdsFromEvents.add(ev.expedienteId);
      }
    }

    const matched: MonthlyWorkRow[] = [];

    for (const c of cases) {
      const creadoKey = getLocalDateKey(c.creadoEn);
      const modKey = getLocalDateKey(c.ultimaModificacion);
      const touchedInPeriod =
        activeCaseIdsFromEvents.has(c.id) ||
        (creadoKey !== null && creadoKey >= effectiveStart && creadoKey <= effectiveEnd) ||
        (modKey !== null && modKey >= effectiveStart && modKey <= effectiveEnd);

      if (!touchedInPeriod) continue;

      const estadoLabel = INSTANCIA_LABELS[c.instancia] || c.instancia || '-';

      matched.push({
        expedienteId: c.id,
        empresa: (c.empresa || 'SIN EMPRESA').toUpperCase(),
        numero: (c.numero || 'S/D').toUpperCase(),
        estadoId: c.instancia,
        estadoLabel,
        ordenanza: (c.ordenanza || '-').toUpperCase(),
        tipoTramite: (c.tramite || '-').toUpperCase(),
      });
    }

    const needle = searchTerm.trim().toLowerCase();
    return matched
      .filter((r) => {
        if (estadoFilter !== 'todos' && r.estadoId !== estadoFilter) return false;
        if (!needle) return true;
        return (
          r.empresa.toLowerCase().includes(needle) ||
          r.numero.toLowerCase().includes(needle) ||
          r.estadoLabel.toLowerCase().includes(needle) ||
          r.ordenanza.toLowerCase().includes(needle) ||
          r.tipoTramite.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => a.empresa.localeCompare(b.empresa) || a.numero.localeCompare(b.numero));
  }, [allEvents, cases, effectiveStart, effectiveEnd, searchTerm, estadoFilter]);

  const bannerTitle = `TRABAJOS DEL PERÍODO ${formatDateArg(effectiveStart)} AL ${formatDateArg(effectiveEnd)}`;
  const subtitleText = `${rows.length} expedientes trabajados en el período seleccionado.`;

  const handleExportExcel = async () => {
    if (rows.length === 0) return;
    setIsExporting('excel');
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'DPAM - División Planes';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Trabajos Último Mes', {
        views: [{ state: 'frozen', ySplit: 3 }],
        pageSetup: {
          orientation: 'landscape',
          paperSize: 9,
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          horizontalCentered: true,
          margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
          printTitlesRow: '3:3',
        },
      });

      sheet.columns = [
        { key: 'empresa', width: 38 },
        { key: 'numero', width: 34 },
        { key: 'estado', width: 22 },
        { key: 'ordenanza', width: 22 },
        { key: 'tramite', width: 34 },
      ];

      sheet.mergeCells('A1:E1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = bannerTitle;
      titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getRow(1).height = 24;

      sheet.mergeCells('A2:E2');
      const subCell = sheet.getCell('A2');
      subCell.value = subtitleText;
      subCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF555555' } };
      subCell.alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getRow(2).height = 18;

      const headers = ['EMPRESA', 'N° DE EXPEDIENTE', 'ESTADO DEL TRÁMITE', 'ORDENANZA', 'TIPO DE TRÁMITE'];
      const headerRow = sheet.getRow(3);
      headerRow.height = 21;
      headers.forEach((text, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = text;
        cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1A1A1A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9DEE5' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          bottom: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          left: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          right: { style: 'thin', color: { argb: 'FFA3ADB8' } },
        };
      });

      const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        bottom: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        left: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        right: { style: 'thin', color: { argb: 'FFB8C0CC' } },
      };

      rows.forEach((r) => {
        const excelRow = sheet.addRow([
          r.empresa,
          r.numero,
          r.estadoLabel.toUpperCase(),
          r.ordenanza,
          r.tipoTramite,
        ]);

        const maxLines = Math.max(
          Math.ceil(r.empresa.length / 36),
          Math.ceil(r.tipoTramite.length / 32),
          1
        );
        excelRow.height = Math.max(19, maxLines * 13 + 5);

        excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = thinBorder;
          cell.font = {
            name: 'Calibri',
            size: 9,
            bold: colNumber <= 2,
            color: { argb: 'FF111827' },
          };
          cell.alignment = {
            horizontal: colNumber === 3 || colNumber === 4 ? 'center' : 'left',
            vertical: 'top',
            wrapText: true,
          };
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Trabajos_Ultimo_Mes_${effectiveStart}_al_${effectiveEnd}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error exportando Excel de trabajos del último mes:', err);
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportPdf = () => {
    if (rows.length === 0) return;
    setIsExporting('pdf');
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const marginX = 10;
      const pageWidth = doc.internal.pageSize.getWidth();
      const usableWidth = pageWidth - marginX * 2; // 277mm

      const bannerY = 10;
      const bannerH = 8.5;
      doc.setFillColor(27, 54, 93);
      doc.rect(marginX, bannerY, usableWidth, bannerH, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(bannerTitle, pageWidth / 2, bannerY + 5.7, { align: 'center' });

      doc.setTextColor(85, 85, 85);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.text(subtitleText, marginX, bannerY + bannerH + 4.2);

      autoTable(doc, {
        startY: bannerY + bannerH + 6.5,
        margin: { top: 12, left: marginX, right: marginX, bottom: 10 },
        tableWidth: usableWidth,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        theme: 'grid',
        head: [['EMPRESA', 'N° DE EXPEDIENTE', 'ESTADO DEL TRÁMITE', 'ORDENANZA', 'TIPO DE TRÁMITE']],
        body: rows.map((r) => [
          r.empresa,
          r.numero,
          r.estadoLabel.toUpperCase(),
          r.ordenanza,
          r.tipoTramite,
        ]),
        styles: {
          font: 'helvetica',
          fontSize: 7.5,
          textColor: [20, 20, 20],
          lineColor: [165, 174, 186],
          lineWidth: 0.2,
          cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: [217, 222, 229],
          textColor: [20, 20, 20],
          fontStyle: 'bold',
          halign: 'center',
          valign: 'middle',
          fontSize: 7.6,
          minCellHeight: 6.5,
        },
        columnStyles: {
          0: { cellWidth: 74, fontStyle: 'bold', halign: 'left' },
          1: { cellWidth: 62, fontStyle: 'bold', halign: 'left' },
          2: { cellWidth: 42, fontStyle: 'normal', halign: 'center' },
          3: { cellWidth: 38, fontStyle: 'normal', halign: 'center' },
          4: { cellWidth: 61, fontStyle: 'normal', halign: 'left' },
        },
      });

      doc.save(`Trabajos_Ultimo_Mes_${effectiveStart}_al_${effectiveEnd}.pdf`);
    } catch (err) {
      console.error('Error exportando PDF de trabajos del último mes:', err);
    } finally {
      setIsExporting(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 print:hidden">
      <div className="bg-white dark:bg-slate-900 w-full max-w-6xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">

        {/* Header */}
        <div className="px-6 py-4 bg-teal-800 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-2xl text-teal-200">calendar_month</span>
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider">Trabajos del Último Mes</h3>
              <p className="text-[11px] text-teal-100/90 font-medium">
                Empresa, N° de expediente, estado del trámite, ordenanza y tipo de trámite
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="size-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            title="Cerrar"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Controles */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-end justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 mb-1">
                Desde
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 mb-1">
                Hasta
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="flex items-center gap-1.5 pb-0.5">
              <button
                type="button"
                onClick={() => applyPreset('last_30')}
                className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Últimos 30 días
              </button>
              <button
                type="button"
                onClick={() => applyPreset('current_month')}
                className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Mes actual
              </button>
              <button
                type="button"
                onClick={() => applyPreset('prev_month')}
                className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Mes anterior
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <span className="material-symbols-outlined text-slate-400 text-[16px] absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                placeholder="Buscar empresa, exp., ordenanza..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500 w-56"
              />
            </div>

            <select
              value={estadoFilter}
              onChange={(e) => setEstadoFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="todos">Estado: Todos</option>
              {Object.entries(INSTANCIA_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Vista Previa */}
        <div className="flex-1 overflow-auto p-6 bg-slate-100 dark:bg-slate-950">
          <div className="bg-white text-slate-900 shadow-md border border-slate-200 rounded-sm p-5 min-w-[820px]">
            <div className="bg-[#1B365D] text-white text-center font-bold text-xs tracking-wide py-2 px-4 uppercase">
              {bannerTitle}
            </div>
            <div className="text-[11px] italic text-slate-600 py-1.5">
              {subtitleText}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <colgroup>
                  <col className="w-[27%]" />
                  <col className="w-[23%]" />
                  <col className="w-[15%]" />
                  <col className="w-[13%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <thead>
                  <tr className="bg-[#D9DEE5] text-slate-900">
                    <th className="border border-slate-400 px-2.5 py-1.5 font-bold text-center uppercase">EMPRESA</th>
                    <th className="border border-slate-400 px-2.5 py-1.5 font-bold text-center uppercase">N° DE EXPEDIENTE</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold text-center uppercase">ESTADO DEL TRÁMITE</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold text-center uppercase">ORDENANZA</th>
                    <th className="border border-slate-400 px-2.5 py-1.5 font-bold text-center uppercase">TIPO DE TRÁMITE</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length > 0 ? (
                    rows.map((r) => (
                      <tr key={r.expedienteId} className="hover:bg-slate-50/80">
                        <td className="border border-slate-400 px-2.5 py-1.5 font-bold align-top break-words">
                          {r.empresa}
                        </td>
                        <td className="border border-slate-400 px-2.5 py-1.5 font-bold align-top break-words">
                          {r.numero}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center align-top uppercase">
                          {r.estadoLabel}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center align-top">
                          {r.ordenanza}
                        </td>
                        <td className="border border-slate-400 px-2.5 py-1.5 align-top break-words">
                          {r.tipoTramite}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="border border-slate-400 py-12 text-center text-slate-400 italic">
                        No se encontraron expedientes trabajados en el período seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span className="font-black text-slate-800 dark:text-white">{rows.length}</span> expedientes listos para exportar
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cerrar
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={rows.length === 0 || isExporting !== null}
              className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center gap-2 shadow-md transition-all active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isExporting === 'excel' ? 'sync' : 'table_chart'}
              </span>
              {isExporting === 'excel' ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={rows.length === 0 || isExporting !== null}
              className="px-5 py-2.5 rounded-lg bg-[#1B365D] hover:bg-[#142947] disabled:opacity-50 text-white text-xs font-black uppercase flex items-center gap-2 shadow-md transition-all active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isExporting === 'pdf' ? 'sync' : 'picture_as_pdf'}
              </span>
              {isExporting === 'pdf' ? 'Generando PDF...' : 'Exportar PDF (.pdf)'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

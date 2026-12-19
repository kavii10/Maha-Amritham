import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { format, parseISO } from 'date-fns';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { MonthlyInvoice, Payment, BusinessSettings } from '@/types/database';
import { formatCurrency } from './calculations';

async function saveOrShareFileOnAndroid(
  fileNameWithExt: string,
  base64Data: string,
  shareTitle: string
) {
  const result = await Filesystem.writeFile({
    path: fileNameWithExt,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: shareTitle,
    text: `${shareTitle} — Maha Amritham`,
    url: result.uri,
    dialogTitle: `Share or Save ${fileNameWithExt}`,
  });
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function exportToCSV(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = row[h] ?? '';
          const str = String(val).replace(/"/g, '""');
          return `"${str}"`;
        })
        .join(',')
    ),
  ];
  const csvText = csvLines.join('\n');

  if (Capacitor.isNativePlatform()) {
    await saveOrShareFileOnAndroid(`${filename}.csv`, utf8ToBase64(csvText), filename);
    return;
  }

  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportToExcel(
  filename: string,
  sheetName: string,
  rows: Record<string, unknown>[]
) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));

  if (Capacitor.isNativePlatform()) {
    const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' }) as string;
    await saveOrShareFileOnAndroid(`${filename}.xlsx`, base64, sheetName);
    return;
  }

  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

async function finalizePDF(doc: jsPDF, filename: string, title: string) {
  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    await saveOrShareFileOnAndroid(`${filename}.pdf`, base64, title);
    return;
  }
  doc.save(`${filename}.pdf`);
}

export async function exportTableToPDF(
  filename: string,
  title: string,
  subtitle: string,
  columns: string[],
  rows: (string | number)[][]
) {
  const doc = new jsPDF();
  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Maha Amritham', 14, 11);
  doc.setFontSize(9);
  doc.text('Nutritious Veg Meals for Our Elders', 14, 17);

  doc.setTextColor(41, 45, 41);
  doc.setFontSize(13);
  doc.text(title, 14, 34);
  doc.setFontSize(9);
  doc.setTextColor(119, 119, 119);
  doc.text(subtitle, 14, 40);

  autoTable(doc, {
    startY: 46,
    head: [columns],
    body: rows,
    headStyles: { fillColor: [23, 77, 56], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 243, 233] },
    styles: { fontSize: 9, cellPadding: 3 },
  });

  await finalizePDF(doc, filename, title);
}

export async function generateInvoicePDF(invoice: MonthlyInvoice, settings?: BusinessSettings | null) {
  const doc = new jsPDF();
  const brandName = settings?.business_name || 'Maha Amritham';
  const tagline = settings?.tagline || 'Nutritious Veg Meals for Our Elders';
  const symbol = settings?.currency_symbol || 'Rs. ';
  const pdfCurrency = (val: number) => formatCurrency(val, 'Rs. ');

  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(brandName, 14, 13);
  doc.setFontSize(9);
  doc.text(tagline, 14, 20);
  doc.setFontSize(11);
  doc.text(`INVOICE: ${invoice.invoice_number}`, 196, 13, { align: 'right' });
  doc.setFontSize(9);
  doc.text(`Date: ${format(new Date(invoice.generated_at), 'dd MMM yyyy')}`, 196, 20, {
    align: 'right',
  });

  doc.setTextColor(41, 45, 41);
  doc.setFontSize(11);
  doc.text('Bill To:', 14, 38);
  doc.setFontSize(10);
  doc.text(invoice.customers?.full_name || 'Customer', 14, 44);
  doc.setFontSize(9);
  doc.setTextColor(119, 119, 119);
  doc.text(`Customer ID: ${invoice.customers?.customer_code || '-'}`, 14, 49);
  doc.text(`Phone: ${invoice.customers?.phone || '-'}`, 14, 54);
  doc.text(`Address: ${invoice.customers?.address || '-'}`, 14, 59);

  doc.setTextColor(41, 45, 41);
  doc.text(
    `Billing Period: ${format(parseISO(invoice.period_start), 'dd MMM yyyy')} - ${format(parseISO(invoice.period_end), 'dd MMM yyyy')}`,
    196,
    44,
    { align: 'right' }
  );
  doc.text(`Status: ${invoice.status.toUpperCase()}`, 196, 50, { align: 'right' });

  const itemRows = (invoice.invoice_items || []).map((item) => [
    item.food_name,
    item.meal_timing.toUpperCase(),
    String(item.quantity),
    pdfCurrency(item.unit_price),
    pdfCurrency(item.amount),
  ]);

  autoTable(doc, {
    startY: 68,
    head: [['Food Item', 'Meal', 'Qty', 'Unit Price', 'Amount']],
    body: itemRows.length ? itemRows : [['Monthly Meal Charges', '-', '-', '-', pdfCurrency(invoice.current_charges)]],
    headStyles: { fillColor: [23, 77, 56], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 243, 233] },
    styles: { fontSize: 9 },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  const summaryRows = [
    ['Breakfast Total', pdfCurrency(invoice.breakfast_total)],
    ['Lunch Total', pdfCurrency(invoice.lunch_total)],
    ['Dinner Total', pdfCurrency(invoice.dinner_total)],
    ['Current Month Charges', pdfCurrency(invoice.current_charges)],
    ['Previous Outstanding Balance', pdfCurrency(invoice.previous_balance)],
    ['Payments Allocated', `-${pdfCurrency(invoice.payments_allocated)}`],
    ['Remaining Balance Due', pdfCurrency(invoice.remaining_balance)],
  ];

  autoTable(doc, {
    startY: finalY,
    body: summaryRows,
    theme: 'plain',
    margin: { left: 110 },
    styles: { fontSize: 9, cellPadding: 2 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
  });

  doc.setFontSize(8);
  doc.setTextColor(119, 119, 119);
  doc.text(`Thank you for trusting ${brandName} (${symbol}).`, 14, 285);
  await finalizePDF(doc, invoice.invoice_number, `Invoice ${invoice.invoice_number}`);
}

export async function generatePaymentReceiptPDF(payment: Payment, settings?: BusinessSettings | null) {
  const doc = new jsPDF();
  const brandName = settings?.business_name || 'Maha Amritham';
  const pdfCurrency = (val: number) => formatCurrency(val, 'Rs. ');

  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(brandName, 14, 12);
  doc.setFontSize(9);
  doc.text('Payment Receipt', 14, 19);
  doc.text(payment.receipt_number, 196, 15, { align: 'right' });

  doc.setTextColor(41, 45, 41);
  autoTable(doc, {
    startY: 36,
    head: [['Field', 'Details']],
    body: [
      ['Receipt Number', payment.receipt_number],
      ['Customer', `${payment.customers?.full_name || '-'} (${payment.customers?.customer_code || '-'})`],
      ['Payment Date', format(parseISO(payment.payment_date), 'dd MMM yyyy')],
      ['Amount Paid', pdfCurrency(payment.amount)],
      ['Payment Method', payment.payment_method.replace('_', ' ').toUpperCase()],
      ['Transaction Reference', payment.transaction_ref || '-'],
      ['Type', payment.is_advance ? 'Advance Payment' : 'Invoice / Balance Payment'],
      ['Status', payment.status.toUpperCase()],
      ['Notes', payment.notes || '-'],
    ],
    headStyles: { fillColor: [23, 77, 56], textColor: [255, 255, 255] },
    styles: { fontSize: 10, cellPadding: 4 },
  });

  await finalizePDF(doc, payment.receipt_number, `Receipt ${payment.receipt_number}`);
}

"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, FileCheck2, Pencil, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NewGstDocumentDialog } from "./new-gst-document-dialog";
import { GstReportDialog } from "./gst-report-dialog";
import { GST_DOC_LABEL } from "@/lib/gst-config";
import { formatInr } from "@/lib/gst";
import { downloadGstPdf } from "@/lib/gst-pdf";
import { isAccountant, isPrivileged } from "@/lib/auth/roles";
import type { GstDocType, GstDocument } from "@/types/gst-document";
import type { Profile } from "@/types/profile";

export function GstDocumentsPanel({
  profile,
  initialDocuments,
}: {
  profile: Profile;
  initialDocuments: GstDocument[];
}) {
  const [documents, setDocuments] = useState<GstDocument[]>(initialDocuments);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [converting, setConverting] = useState<string | null>(null);
  const [editing, setEditing] = useState<GstDocument | null>(null);
  const canDelete = isPrivileged(profile.role) || isAccountant(profile.role);

  async function refresh() {
    const { data, error } = await createClient()
      .from("gst_documents")
      .select("*")
      .order("doc_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) toast.error(`Could not load GST documents: ${error.message}`);
    else setDocuments(data as GstDocument[]);
  }

  const visible = useMemo(() => {
    const q = search.toLowerCase();
    return documents.filter(
      (d) =>
        (!typeFilter || d.doc_type === typeFilter) &&
        (!fromDate || d.doc_date >= fromDate) &&
        (!toDate || d.doc_date <= toDate) &&
        (!q || `${d.doc_number} ${d.customer_name} ${d.description}`.toLowerCase().includes(q)),
    );
  }, [documents, typeFilter, search, fromDate, toDate]);

  // Proforma id -> the invoice made from it, so a proforma is converted only once
  const invoiceForProforma = useMemo(() => {
    const map = new Map<string, GstDocument>();
    for (const d of documents) if (d.doc_type === "invoice" && d.ref_document_id) map.set(d.ref_document_id, d);
    return map;
  }, [documents]);

  const [withSignature, setWithSignature] = useState(false);

  async function handleDownload(doc: GstDocument) {
    const ref = doc.ref_document_id ? documents.find((d) => d.id === doc.ref_document_id) : null;
    try {
      await downloadGstPdf(doc, ref?.doc_number, withSignature);
    } catch (e) {
      toast.error(`Could not create the PDF: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  async function handleConvert(proforma: GstDocument) {
    if (invoiceForProforma.has(proforma.id)) return;
    if (!window.confirm(`Create a tax invoice from ${proforma.doc_number}? The proforma stays as it is.`)) return;
    setConverting(proforma.id);
    const { data, error } = await createClient()
      .from("gst_documents")
      .insert({
        doc_type: "invoice",
        doc_date: new Date().toLocaleDateString("en-CA"),
        brand: proforma.brand,
        booking_id: proforma.booking_id,
        ref_document_id: proforma.id,
        customer_name: proforma.customer_name,
        customer_gstin: proforma.customer_gstin,
        customer_address: proforma.customer_address,
        customer_state_code: proforma.customer_state_code,
        description: proforma.description,
        hsn_sac: proforma.hsn_sac,
        taxable_value: proforma.taxable_value,
        gst_rate: proforma.gst_rate,
        cgst: proforma.cgst,
        sgst: proforma.sgst,
        igst: proforma.igst,
        total: proforma.total,
        line_items: proforma.line_items,
        paid_amount: 0,
        paid_date: null,
        notes: proforma.notes,
        created_by: profile.id,
      })
      .select()
      .single();
    setConverting(null);
    if (error || !data) {
      toast.error(`Could not create the invoice: ${error?.message ?? "unknown error"}`);
      return;
    }
    const invoice = data as GstDocument;
    toast.success(`Invoice ${invoice.doc_number} created`);
    await refresh();
    try {
      await downloadGstPdf(invoice, proforma.doc_number, withSignature);
    } catch (e) {
      toast.error(`Invoice saved, but the PDF failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  async function handleDelete(doc: GstDocument) {
    if (!window.confirm(`Delete ${doc.doc_number}? This cannot be undone.`)) return;
    const { error } = await createClient().from("gst_documents").delete().eq("id", doc.id);
    if (error) {
      toast.error(`Delete failed: ${error.message}`);
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    toast.success("Document deleted");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="gst-search" className="text-xs text-muted-foreground">
              Search
            </Label>
            <Input
              id="gst-search"
              placeholder="Number, customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-52"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Type</Label>
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v ?? "")}>
              <SelectTrigger className="w-40">
                <SelectValue>{(v: string) => GST_DOC_LABEL[v as GstDocType] ?? "All"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(GST_DOC_LABEL) as GstDocType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {GST_DOC_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-from" className="text-xs text-muted-foreground">
              From
            </Label>
            <Input id="gst-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-to" className="text-xs text-muted-foreground">
              To
            </Label>
            <Input id="gst-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-40" />
          </div>
          {(typeFilter || search || fromDate || toDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTypeFilter("");
                setSearch("");
                setFromDate("");
                setToDate("");
              }}
            >
              Clear
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">PDF signature</Label>
            <Select value={withSignature ? "yes" : "no"} onValueChange={(v) => setWithSignature(v === "yes")}>
              <SelectTrigger className="w-40">
                <SelectValue>{(v: string) => (v === "yes" ? "With signature" : "No signature")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="no">No signature</SelectItem>
                <SelectItem value="yes">With signature</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <GstReportDialog documents={documents} />
          <NewGstDocumentDialog profile={profile} documents={documents} onAdded={refresh} />
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No GST documents yet.</p>
      ) : (
        <div className="rounded-lg bg-card/80 shadow-xl shadow-black/[0.14] backdrop-blur-md ring-1 ring-black/[0.03]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Brand</TableHead>
                <TableHead>Taxable</TableHead>
                <TableHead>GST</TableHead>
                <TableHead>Total</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.doc_number}</TableCell>
                  <TableCell>{GST_DOC_LABEL[d.doc_type]}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(`${d.doc_date}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </TableCell>
                  <TableCell>{d.customer_name}</TableCell>
                  <TableCell className="text-muted-foreground">{d.brand}</TableCell>
                  <TableCell>₹{formatInr(d.taxable_value)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    ₹{formatInr(d.cgst + d.sgst + d.igst)} ({d.gst_rate}%)
                  </TableCell>
                  <TableCell className={d.doc_type === "credit_note" ? "text-destructive" : "font-medium"}>
                    {d.doc_type === "credit_note" ? "-" : ""}₹{formatInr(d.total)}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      {d.doc_type === "proforma" &&
                        (invoiceForProforma.has(d.id) ? (
                          <span className="whitespace-nowrap px-2 text-xs text-muted-foreground">
                            Converted → {invoiceForProforma.get(d.id)!.doc_number}
                          </span>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={converting === d.id}
                            onClick={() => handleConvert(d)}
                          >
                            <FileCheck2 />
                            {converting === d.id ? "Converting..." : "Convert to invoice"}
                          </Button>
                        ))}
                      <Button variant="ghost" size="icon-sm" aria-label="Download PDF" onClick={() => handleDownload(d)}>
                        <Download />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label="Edit document" onClick={() => setEditing(d)}>
                        <Pencil />
                      </Button>
                      {canDelete && (
                        <Button variant="ghost" size="icon-sm" aria-label="Delete document" onClick={() => handleDelete(d)}>
                          <Trash2 className="text-destructive" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && (
        <NewGstDocumentDialog
          key={editing.id}
          profile={profile}
          documents={documents}
          onAdded={refresh}
          editDoc={editing}
          onEditClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

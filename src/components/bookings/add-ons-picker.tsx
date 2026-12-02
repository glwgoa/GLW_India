"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { YACHT_ADD_ONS } from "@/lib/booking-yacht";
import type { AddOnItem, BookingProduct } from "@/types/booking";

/** Add-on name that can be filled from inventory products in category "drone". */
const DRONE_ADD_ON = "Drone";

/** Per add-on form state. Prices stay strings so the inputs can be cleared. */
export type AddOnSelection = Record<
  string,
  { b2b: string; sale: string; productId?: string; productName?: string }
>;

const toNumber = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? 0 : Number(v));

export function buildAddOnItems(selection: AddOnSelection, products: BookingProduct[]): AddOnItem[] {
  return Object.entries(selection).map(([name, v]) => {
    const productName = v.productName ?? products.find((p) => p.id === v.productId)?.name;
    return {
      name,
      b2b_price: toNumber(v.b2b),
      sale_price: toNumber(v.sale),
      ...(v.productId ? { product_id: v.productId } : {}),
      ...(productName && v.productId ? { product_name: productName } : {}),
    };
  });
}

/** Rebuild the form state from a saved booking (priced items first, legacy names as unpriced). */
export function selectionFromBooking(
  names: string[] | null | undefined,
  items: AddOnItem[] | null | undefined,
): AddOnSelection {
  const selection: AddOnSelection = {};
  for (const name of names ?? []) selection[name] = { b2b: "", sale: "" };
  for (const i of items ?? []) {
    selection[i.name] = {
      b2b: String(i.b2b_price ?? ""),
      sale: String(i.sale_price ?? ""),
      productId: i.product_id,
      productName: i.product_name,
    };
  }
  return selection;
}

export function AddOnsPicker({
  selection,
  onChange,
  products,
}: {
  selection: AddOnSelection;
  onChange: (next: AddOnSelection) => void;
  products: BookingProduct[];
}) {
  const droneProducts = products.filter((p) => p.category?.toLowerCase() === "drone");
  const selected = Object.keys(selection);
  const b2bTotal = selected.reduce((s, n) => s + toNumber(selection[n].b2b), 0);
  const saleTotal = selected.reduce((s, n) => s + toNumber(selection[n].sale), 0);

  function toggle(name: string) {
    if (selection[name]) {
      const next = { ...selection };
      delete next[name];
      onChange(next);
    } else {
      onChange({ ...selection, [name]: { b2b: "", sale: "" } });
    }
  }

  function update(name: string, patch: Partial<AddOnSelection[string]>) {
    onChange({ ...selection, [name]: { ...selection[name], ...patch } });
  }

  return (
    <div className="space-y-3">
      <Label>Add-ons</Label>
      <div className="flex flex-wrap gap-2">
        {YACHT_ADD_ONS.map((name) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant={selection[name] ? "default" : "outline"}
            onClick={() => toggle(name)}
          >
            {name}
          </Button>
        ))}
      </div>

      {selected.map((name) => {
        const v = selection[name];
        return (
          <div key={name} className="space-y-2 rounded-md border p-3">
            <p className="text-xs font-medium">{name}</p>

            {name === DRONE_ADD_ON &&
              (droneProducts.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {droneProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        update(name, {
                          productId: p.id,
                          productName: p.name,
                          b2b: p.b2b_price != null ? String(p.b2b_price) : "",
                          sale: p.sale_price != null ? String(p.sale_price) : "",
                        })
                      }
                      className={`rounded-md border p-2 text-left text-xs transition-colors ${
                        v.productId === p.id ? "border-primary bg-primary/5" : "hover:bg-muted"
                      }`}
                    >
                      <span className="block font-medium">{p.name}</span>
                      <span className="text-muted-foreground">
                        B2B ₹{(p.b2b_price ?? 0).toLocaleString("en-IN")} · Sale ₹
                        {(p.sale_price ?? 0).toLocaleString("en-IN")}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No drone products in inventory — enter the prices below.
                </p>
              ))}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`addon-b2b-${name}`} className="text-xs">
                  {name} B2B price (₹)
                </Label>
                <Input
                  id={`addon-b2b-${name}`}
                  type="number"
                  min="0"
                  step="any"
                  value={v.b2b}
                  onChange={(e) => update(name, { b2b: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`addon-sale-${name}`} className="text-xs">
                  {name} customer price (₹)
                </Label>
                <Input
                  id={`addon-sale-${name}`}
                  type="number"
                  min="0"
                  step="any"
                  value={v.sale}
                  onChange={(e) => update(name, { sale: e.target.value })}
                />
              </div>
            </div>
          </div>
        );
      })}

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>Add-ons B2B total: ₹{b2bTotal.toLocaleString("en-IN")}</span>
          <span>Add-ons customer total: ₹{saleTotal.toLocaleString("en-IN")}</span>
        </div>
      )}
    </div>
  );
}

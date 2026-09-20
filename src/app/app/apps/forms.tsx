"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input, Select } from "@/components/ui";
import { addAllowedApp } from "../devices/actions";

export function AddAppForm({ wallets, suggestions }: { wallets: { id: string; code: string; name: string }[]; suggestions: { packageName: string; label: string; walletCode: string }[] }) {
  const [pkg, setPkg] = useState("");
  const [label, setLabel] = useState("");
  const [walletId, setWalletId] = useState("");
  const pick = (s: { packageName: string; label: string; walletCode: string }) => {
    setPkg(s.packageName);
    setLabel(s.label);
    setWalletId(wallets.find((w) => w.code === s.walletCode)?.id ?? "");
  };
  return (
    <div className="space-y-4">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">اقتراحات (تأكد من اسم الحزمة على الهاتف):</span>
          {suggestions.map((s) => (
            <button key={s.packageName} type="button" onClick={() => pick(s)} className="rounded-full border border-line-strong px-3 py-0.5 hover:bg-paper">
              {s.label}
            </button>
          ))}
        </div>
      )}
      <ActionForm action={addAllowedApp} className="grid gap-4 md:grid-cols-[1.4fr_1fr_1fr_auto_auto]">
        {(state) => (
          <>
            <Field label="اسم الحزمة (package name)" error={state?.errors?.packageName}>
              <Input name="packageName" value={pkg} onChange={(e) => setPkg(e.target.value)} required dir="ltr" className="font-mono text-start" placeholder="com.example.wallet" />
            </Field>
            <Field label="الاسم الظاهر" error={state?.errors?.label}>
              <Input name="label" value={label} onChange={(e) => setLabel(e.target.value)} required placeholder="مثال: جيب" />
            </Field>
            <Field label="قراءة المبلغ بأنماط محفظة" hint="اختياري — لا يغيّر النص الأصلي">
              <Select name="walletId" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
                <option value="">بدون</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="اللون" error={state?.errors?.color}>
              <Input name="color" type="color" defaultValue="#2b6cb0" className="h-10 w-16 p-1" />
            </Field>
            <div className="flex items-end">
              <SubmitButton pendingText="…">إضافة</SubmitButton>
            </div>
          </>
        )}
      </ActionForm>
    </div>
  );
}

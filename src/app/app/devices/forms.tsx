"use client";

import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input } from "@/components/ui";
import { claimDisplay, renameDevice } from "./actions";

export function ClaimDisplayForm({ initialCode }: { initialCode?: string }) {
  return (
    <ActionForm action={claimDisplay} className="grid gap-4 sm:grid-cols-[auto_1fr_auto]">
      {(state) => (
        <>
          <Field label="رمز الاقتران" hint="6 أحرف كما تظهر على الشاشة" error={state?.errors?.code}>
            <Input name="code" defaultValue={initialCode ?? ""} required dir="ltr" className="w-40 text-center font-mono text-lg uppercase tracking-[0.3em]" maxLength={8} autoComplete="off" />
          </Field>
          <Field label="اسم الشاشة (اختياري)">
            <Input name="name" placeholder="مثال: شاشة الكاشير" />
          </Field>
          <div className="flex items-end">
            <SubmitButton pendingText="جارٍ الربط…">ربط الشاشة</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}

export function RenameForm({ id, name }: { id: string; name: string }) {
  return (
    <form action={renameDevice} className="flex items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <Input name="name" defaultValue={name} className="h-8 w-44 text-[13px]" onBlur={(e) => e.currentTarget.form?.requestSubmit()} />
    </form>
  );
}

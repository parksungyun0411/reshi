"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { Missing } from "@/app/missing";
import { db } from "@/lib/db/db";
import { useRecords } from "@/lib/db/use-records";
import { EditForm } from "./edit-form";

export default function EditReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const data = useRecords(async () => {
    const receipt = await db.receipts.get(id);
    if (!receipt) return null;
    const trip = await db.trips.get(receipt.tripId);
    return { receipt, memberIds: trip?.members.map((m) => m.id) ?? [] };
  }, [id]);

  // The form keeps the receipt it was opened with: the draft points to its items, and another tab may change or delete it.
  const [opened, setOpened] = useState(data);
  if (data && opened?.receipt.id !== data.receipt.id) setOpened(data);
  if (opened?.receipt.id === id) {
    return <EditForm key={id} receipt={opened.receipt} memberIds={opened.memberIds} />;
  }

  if (data === undefined) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  return <Missing>영수증을 찾을 수 없습니다.</Missing>;
}

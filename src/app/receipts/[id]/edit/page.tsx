"use client";

import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useParams } from "next/navigation";
import { db } from "@/lib/db/db";
import { EditForm } from "./edit-form";

export default function EditReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const data = useLiveQuery(async () => {
    const receipt = await db.receipts.get(id);
    if (!receipt) return null;
    const trip = await db.trips.get(receipt.tripId);
    return { receipt, memberIds: trip?.members.map((m) => m.id) ?? [] };
  }, [id]);

  if (data === undefined) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  if (data === null) {
    return (
      <div className="space-y-3">
        <p>영수증을 찾을 수 없습니다.</p>
        <Link href="/" className="text-teal-700 underline">
          여행 목록으로
        </Link>
      </div>
    );
  }
  return <EditForm key={id} receipt={data.receipt} memberIds={data.memberIds} />;
}

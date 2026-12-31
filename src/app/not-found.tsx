import type { Metadata } from "next";
import { Missing } from "./missing";

export const metadata: Metadata = { title: "페이지를 찾을 수 없습니다 - reshi" };

export default function NotFound() {
  return <Missing>페이지를 찾을 수 없습니다.</Missing>;
}

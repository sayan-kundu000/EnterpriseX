import type { Metadata } from "next";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "EnterpriseX ERP — Integrated Finance, Procurement, Inventory & Sales",
  description:
    "Modular enterprise resource planning platform connecting procurement, approvals, warehouse stock ledger, sales, 3-way invoice matching, double-entry finance, and incident recovery.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

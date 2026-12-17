// Layout for CloudObjectIQ website
import "./globals.css";
import Header from "../components/Header";
import Footer from "../components/Footer";

export const metadata = {
  title: "CloudObjectIQ – Query Cost Prediction for Cloud Data Lakes",
  description:
    "Run SQL over Parquet, CSV, and ORC in S3, Azure ADLS/Blob, and MinIO with pre-execution scan and cost predictions.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#0b0f19] text-slate-50 font-sans">
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}

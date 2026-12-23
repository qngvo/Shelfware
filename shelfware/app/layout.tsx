import type { Metadata } from "next";
import { Carlito, DM_Sans, Inter, JetBrains_Mono, Lato, Montserrat, Open_Sans, Plus_Jakarta_Sans, Poppins, Roboto } from "next/font/google";
import "./globals.css";

// Served from our own site, so opening Shelfware does not contact Google.
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], axes: ["opsz"], style: ["normal", "italic"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jetBrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"] });
const plusJakartaSans = Plus_Jakarta_Sans({ variable: "--font-plus-jakarta-sans", subsets: ["latin"] });

// Stands in for Calibri on a computer that does not have it.
const carlito = Carlito({ variable: "--font-carlito", weight: ["400", "700"], style: ["normal", "italic"], preload: false });

// Fonts a user can pick for slide text. The browser downloads one only when a slide uses it.
const lato = Lato({ variable: "--font-lato", weight: ["400", "700"], style: ["normal", "italic"], preload: false });
const montserrat = Montserrat({ variable: "--font-montserrat", style: ["normal", "italic"], preload: false });
const openSans = Open_Sans({ variable: "--font-open-sans", style: ["normal", "italic"], preload: false });
const poppins = Poppins({ variable: "--font-poppins", weight: ["400", "700"], style: ["normal", "italic"], preload: false });
const roboto = Roboto({ variable: "--font-roboto", style: ["normal", "italic"], preload: false });

const fonts = [dmSans, inter, jetBrainsMono, plusJakartaSans, carlito, lato, montserrat, openSans, poppins, roboto];

export const metadata: Metadata = {
  title: "Shelfware — HTML to Editable PPTX Converter",
  description:
    "Convert HTML slide decks and documents into native, fully editable PowerPoint (.pptx) presentations right in your browser.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={fonts.map((font) => font.variable).join(" ")}
    >
      <body>{children}</body>
    </html>
  );
}

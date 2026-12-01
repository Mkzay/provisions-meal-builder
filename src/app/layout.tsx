import { SessionWrapper } from "@/components/SessionWrapper";
import { ThemeProvider } from "@/lib/theme-context";
import { UpdateNotification } from "@/components/UpdateNotification";
import { Toaster } from "@/components/Toaster";
import { MotionPreferences } from "@/components/MotionPreferences";
import type { Metadata, Viewport } from "next";
import { Fraunces, Outfit, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const siteUrl = process.env.NEXTAUTH_URL || "https://provisions-meal-builder.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Provisions — Kitchen Decider & Meal Sanctuary",
    template: "%s | Provisions",
  },
  description:
    "Zero-friction kitchen decider and pantry pairings designed to banish meal fatigue.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/icon.svg",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "Provisions",
    title: "Provisions — Kitchen Decider & Meal Sanctuary",
    description:
      "Zero-friction pantry pairings and ready-meal suggestions to overcome daily meal fatigue.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Provisions — Kitchen Decider & Meal Sanctuary",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Provisions — Kitchen Decider & Meal Sanctuary",
    description:
      "Zero-friction pantry pairings and ready-meal suggestions to overcome daily meal fatigue.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Provisions",
  },
  formatDetection: {
    telephone: false,
  },
};

// Self-hosted at build time: no request to Google from the visitor's browser, and no
// layout shift while fonts load. All three are variable fonts, one file per family.
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"], variable: "--font-fraunces", display: "swap" });

export const viewport: Viewport = {
  // Matches the page background, so the status bar and browser chrome blend in.
  // ThemeProvider rewrites these when someone picks a theme in the app.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FDFBF7" },
    { media: "(prefers-color-scheme: dark)", color: "#141210" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android: the keyboard shrinks the layout, as it does on iOS.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`h-full antialiased ${outfit.variable} ${jakarta.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <link rel="icon" type="image/svg+xml" href="/icon.svg" />
        <link rel="alternate icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var s=localStorage.getItem('provisions-theme');var p=window.matchMedia('(prefers-color-scheme: dark)').matches;if(s==='dark'||(s!=='light'&&p)){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}else{document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}if(s==='dark'||s==='light'){document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.setAttribute('content',s==='dark'?'#141210':'#FDFBF7');m.removeAttribute('media');});}}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground selection:bg-saffron-200 selection:text-foreground">
        <SessionWrapper>
          <ThemeProvider>
            <MotionPreferences>
              {children}
              <UpdateNotification />
              <Toaster />
            </MotionPreferences>
          </ThemeProvider>
        </SessionWrapper>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function(err) {
                    console.log('SW registration skipped:', err);
                  });
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}

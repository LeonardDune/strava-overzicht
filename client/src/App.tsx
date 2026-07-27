import { ModeToggle } from "@/components/mode-toggle.tsx";
import { ThemeProvider } from "@/components/theme-provider.tsx";
import { MainNav } from "@/components/layout/main-nav.tsx";

function App() {
  return (
    <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-50 w-full border-b bg-background/95 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="container flex h-14 items-center">
            <MainNav />
            <nav className="ml-auto flex items-center space-x-4">
              <ModeToggle />
            </nav>
          </div>
        </header>
        <main className="flex-1">
          <div className="container relative pb-10">
            <section className="mx-auto flex max-w-[980px] flex-col items-center gap-2 py-8 md:py-12 md:pb-8 lg:py-24 lg:pb-20">
              <h1 className="text-center text-3xl font-bold leading-tight tracking-tighter md:text-5xl lg:leading-[1.1]">
                Welkom bij Strava Overzicht
              </h1>
              <p className="max-w-[750px] text-center text-lg text-muted-foreground sm:text-xl">
                Visualiseer je Strava-activiteiten op een interactieve kaart.
              </p>
            </section>
          </div>
        </main>
        <footer className="py-6 md:px-8 md:py-0">
          <div className="container flex flex-col items-center justify-between gap-4 md:h-24 md:flex-row">
            <p className="text-balance text-center text-sm leading-loose text-muted-foreground md:text-left">
              Gebouwd door Renzo.
            </p>
          </div>
        </footer>
      </div>
    </ThemeProvider>
  );
}

export default App;
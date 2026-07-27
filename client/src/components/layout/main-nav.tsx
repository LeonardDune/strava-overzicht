import * as React from "react"
import { Link } from "react-router-dom"

import { cn } from "@/lib/utils.ts"
import { Button } from "@/components/ui/button.tsx"

export function MainNav() {
  return (
    <nav className="flex items-center space-x-4 lg:space-x-6">
      <Link
        to="/overview"
        className={cn(
          "text-sm font-medium transition-colors hover:text-primary"
        )}
      >
        Overzicht
      </Link>
      <Link
        to="/activities"
        className={cn(
          "text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
        )}
      >
        Activiteiten
      </Link>
      <Link
        to="/settings"
        className={cn(
          "text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
        )}
      >
        Instellingen
      </Link>
    </nav>
  )
}

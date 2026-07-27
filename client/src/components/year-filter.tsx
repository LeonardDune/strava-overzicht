import * as React from "react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx"

interface YearFilterProps {
  selectedYear: string;
  onYearChange: (year: string) => void;
}

export function YearFilter({ selectedYear, onYearChange }: YearFilterProps) {
  const years = ["2024", "2023", "2022", "2021", "2020"]; // Dummy data

  return (
    <Select value={selectedYear} onValueChange={onYearChange}>
      <SelectTrigger className="w-[180px]">
        <SelectValue placeholder="Select Year" />
      </SelectTrigger>
      <SelectContent>
        {years.map((year) => (
          <SelectItem key={year} value={year}>
            {year}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

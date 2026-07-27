import * as React from "react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx"

interface TypeFilterProps {
  selectedType: string;
  onTypeChange: (type: string) => void;
}

export function TypeFilter({ selectedType, onTypeChange }: TypeFilterProps) {
  const types = ["Run", "Ride", "Swim"]; // Dummy data

  return (
    <Select value={selectedType} onValueChange={onTypeChange}>
      <SelectTrigger className="w-[180px]">
        <SelectValue placeholder="Select Type" />
      </SelectTrigger>
      <SelectContent>
        {types.map((type) => (
          <SelectItem key={type} value={type}>
            {type}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

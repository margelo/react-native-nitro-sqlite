'use client'

import { TabsList, TabsTrigger } from 'fumadocs-ui/components/tabs'
import { Tabs } from 'fumadocs-ui/components/ui/tabs'
import { createContext, use, useState, type ReactNode } from 'react'

const libraries = {
  drizzle: 'Drizzle ORM',
  typeorm: 'TypeORM',
  'mikro-orm': 'MikroORM',
  kysely: 'Kysely',
}

const Selection = createContext<[string, (value: string) => void] | null>(null)

export function OrmExamples({ children }: { children: ReactNode }) {
  const selection = useState('drizzle')
  return <Selection value={selection}>{children}</Selection>
}

export function OrmTabs({
  section,
  children,
}: {
  section: 'install' | 'usage'
  children: ReactNode
}) {
  const selection = use(Selection)
  if (!selection) throw new Error('OrmTabs requires an OrmExamples parent.')
  const [library, selectLibrary] = selection

  return (
    <Tabs
      value={library}
      onValueChange={selectLibrary}
      updateAnchor
      className="my-4 overflow-hidden rounded-xl border bg-fd-secondary"
    >
      <TabsList aria-label={section === 'install' ? 'Library to install' : 'Library to use'}>
        {Object.entries(libraries).map(([id, label]) => (
          <TabsTrigger
            key={id}
            value={id}
            aria-controls={section === 'install' ? id : `use-${id}`}
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {section === 'install' ? (
        <div className="orm-install-panels">{children}</div>
      ) : children}
    </Tabs>
  )
}

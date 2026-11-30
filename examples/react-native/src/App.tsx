import React, { useEffect, useState } from 'react'
import 'reflect-metadata'
import { createStaticNavigation } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { readBenchmarkLaunch, type BenchmarkLaunch } from './benchmarks/autorun'
import { RootStack } from './navigation'

const Navigation = createStaticNavigation(RootStack)

export default function App() {
  const [launch, setLaunch] = useState<BenchmarkLaunch | null>()

  useEffect(() => {
    void readBenchmarkLaunch().then(setLaunch)
  }, [])

  if (launch === undefined) return null

  const initialState = launch
    ? {
        index: 1,
        routes: [
          { name: 'NitroSQLite Example' },
          { name: 'Benchmarks', params: { autorun: launch } },
        ],
      }
    : undefined

  return (
    <>
      <Navigation initialState={initialState} />
      <StatusBar style="auto" />
    </>
  )
}

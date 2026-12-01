import React from 'react'
import 'reflect-metadata'
import { createStaticNavigation } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { RootStack } from './navigation'

const Navigation = createStaticNavigation(RootStack)

export default function App() {
  return (
    <>
      <Navigation />
      <StatusBar style="auto" />
    </>
  )
}

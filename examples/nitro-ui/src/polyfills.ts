import 'nitro-ui-renderer'
import './browserTimers'
import 'reflect-metadata'
import { Buffer } from '../generated/buffer'
import { registerVectorExtensions } from 'nitro-sqlite-vec'

Object.assign(globalThis, { Buffer })

registerVectorExtensions()

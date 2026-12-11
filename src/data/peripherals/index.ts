import { ACTUATORS } from './actuators'
import { COMMS } from './comms'
import { DISPLAY } from './display'
import { EXPANDERS } from './expanders'
import { IO } from './io'
import { SENSORS } from './sensors'
import type { Recipe } from './types'

export const RECIPES: Recipe[] = [...DISPLAY, ...SENSORS, ...ACTUATORS, ...COMMS, ...IO, ...EXPANDERS]

export const recipeById = (id: string) => RECIPES.find(r => r.id === id) ?? RECIPES[0]

export * from './types'
export { PIN_TIPS } from './tips'
export { chipParts } from './expanders'

import clsx from 'clsx'
import { RotateCcw, Sliders } from 'lucide-react'
import { useState } from 'react'

import { DRIVER_DAY_TEMPLATES, DRIVER_SLOTS, SHOPPER_COVERAGE, effectiveCoverage, effectiveShopperCoverage } from '../coverageTemplate'
import { shortHour } from '../utils'

interface Props {
  coverageScale: number
  coverageOverrides: Record<number, number[]>
  onSetOverride: (dayOfWeek: number, slotIndex: number, value: number) => void
  onReset: () => void
  /** Shopper (grocery-store) demand — edited independently of driver coverage.
   *  When these are provided a Drivers/Shoppers toggle appears. */
  shopperCoverageOverrides?: Record<number, number[]>
  onSetShopperOverride?: (dayOfWeek: number, slotIndex: number, value: number) => void
  onResetShopper?: () => void
  /** When true, render the grid body directly without the collapsible
   *  toggle header. Used when the editor is hosted inside a modal where
   *  the toggle is redundant. */
  alwaysOpen?: boolean
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_ORDER = [4, 5, 6, 0, 1, 2, 3]  // Thu-Wed work week order
const SLOT_LEN = DRIVER_SLOTS.length

export function CoverageGridEditor({
  coverageScale, coverageOverrides, onSetOverride, onReset,
  shopperCoverageOverrides, onSetShopperOverride, onResetShopper,
  alwaysOpen,
}: Props) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'driver' | 'shopper'>('driver')
  const hasShopper = !!onSetShopperOverride && !!shopperCoverageOverrides && !!onResetShopper
  const isOpen = alwaysOpen || open

  // Active pool's data + handlers.
  const shopperTab = hasShopper && tab === 'shopper'
  const overrides = shopperTab ? shopperCoverageOverrides! : coverageOverrides
  const baselineFor = (dow: number) =>
    shopperTab ? (SHOPPER_COVERAGE[dow] ?? new Array(SLOT_LEN).fill(0)) : DRIVER_DAY_TEMPLATES[dow].requiredCoverage
  const effectiveFor = (dow: number) =>
    shopperTab ? effectiveShopperCoverage(dow, shopperCoverageOverrides!) : effectiveCoverage(dow, coverageScale, coverageOverrides)
  const setValue = shopperTab ? onSetShopperOverride! : onSetOverride
  const resetValue = shopperTab ? onResetShopper! : onReset
  const overrideCount = Object.keys(overrides).length

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50">
      {!alwaysOpen && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-800"
        >
          <Sliders className="h-4 w-4" />
          Customize coverage targets
          {(Object.keys(coverageOverrides).length + (shopperCoverageOverrides ? Object.keys(shopperCoverageOverrides).length : 0)) > 0 && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
              edited
            </span>
          )}
          <span className="ml-auto text-xs text-slate-400">{isOpen ? 'hide' : 'show'}</span>
        </button>
      )}

      {isOpen && (
        <div className={clsx('px-4 py-3', !alwaysOpen && 'border-t border-slate-200')}>
          {hasShopper && (
            <div className="mb-3 inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setTab('driver')}
                className={clsx('rounded-md px-3 py-1 transition', tab === 'driver' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
              >
                Drivers
              </button>
              <button
                type="button"
                onClick={() => setTab('shopper')}
                className={clsx('rounded-md px-3 py-1 transition', tab === 'shopper' ? 'bg-purple-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
              >
                Shoppers
              </button>
            </div>
          )}

          <p className="mb-3 text-xs text-slate-500">
            {shopperTab ? (
              <>Edit the number of <span className="font-semibold text-purple-700">shoppers</span> (grocery store) needed per hourly slot. This is a separate pool — it never affects the driver schedule. Empty cell = baseline.</>
            ) : (
              <>Edit the number of <span className="font-semibold">drivers</span> needed in each hourly slot. The coverage scale ({coverageScale.toFixed(2)}×) still applies on top. Empty cell = baseline.</>
            )}
          </p>

          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 px-2 py-1 text-left font-semibold text-slate-500">Day</th>
                  {DRIVER_SLOTS.map((slot, i) => (
                    <th key={i} className="min-w-[44px] px-1 py-1 text-center font-normal text-slate-500">
                      {shortHour(slot.label)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DAY_ORDER.map((dow) => {
                  const baseline = baselineFor(dow)
                  const override = overrides[dow]
                  const effective = effectiveFor(dow)
                  return (
                    <tr key={dow} className="border-t border-slate-100">
                      <td className="sticky left-0 z-10 bg-slate-50 px-2 py-1 font-semibold text-slate-700">
                        {DAY_NAMES[dow]}
                      </td>
                      {baseline.map((base, si) => {
                        const value = override?.[si] ?? base
                        const eff = effective[si]
                        const isOverridden = override && override[si] !== base
                        const ring = shopperTab ? 'focus:ring-purple-300' : 'focus:ring-blue-300'
                        const overrideStyle = shopperTab
                          ? 'border-purple-300 bg-purple-50 text-purple-800'
                          : 'border-blue-300 bg-blue-50 text-blue-800'
                        return (
                          <td key={si} className="px-0.5 py-1">
                            <input
                              type="number"
                              min={0}
                              max={999}
                              value={value}
                              onChange={(e) => setValue(dow, si, Number(e.target.value) || 0)}
                              title={shopperTab ? `Shoppers needed · baseline ${base}` : `Effective ${eff} after ${coverageScale.toFixed(2)}× scale · baseline ${base}`}
                              className={clsx(
                                'w-10 rounded border px-1 py-0.5 text-center text-[11px] tabular-nums outline-none transition',
                                isOverridden ? `${overrideStyle} focus:ring-1 ${ring}` : `border-slate-200 bg-white text-slate-600 focus:ring-1 ${ring}`,
                              )}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {overrideCount > 0 && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={resetValue}
                className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                Reset {shopperTab ? 'shoppers' : 'drivers'} to defaults
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

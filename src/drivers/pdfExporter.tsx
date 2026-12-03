import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer'
import { format, parseISO } from 'date-fns'

import { DRIVER_SLOTS } from './coverageTemplate'
import type { DriverSchedule, EmploymentType, GeneratedDriverSchedule } from './types'

// ─── Helpers ──────────────────────────────────────────────────────────────
// Slots are uniform 1h, 8 AM → 11 PM, so the clock is just an arithmetic
// progression. Kept as a precomputed array for symmetry with the dispatcher
// PDF (and to keep shift-string assembly identical).
const SLOT_CLOCK: number[] = (() => {
  const times: number[] = []
  let t = 8
  for (const slot of DRIVER_SLOTS) {
    times.push(t)
    t += slot.hours
  }
  times.push(t)
  return times
})()

function fmtTime(h: number): string {
  const wh = Math.floor(h)
  const mins = Math.round((h - wh) * 60)
  const pm = wh >= 12
  const h12 = wh === 0 ? 12 : wh > 12 ? wh - 12 : wh
  const suffix = pm ? 'PM' : 'AM'
  return mins === 0 ? `${h12}${suffix}` : `${h12}:${String(mins).padStart(2, '0')}${suffix}`
}

function shiftStr(slots: boolean[]): string {
  const ranges: string[] = []
  let start = -1
  for (let i = 0; i <= slots.length; i++) {
    const on = i < slots.length && slots[i]
    if (on && start < 0) start = i
    else if (!on && start >= 0) {
      ranges.push(`${fmtTime(SLOT_CLOCK[start])}–${fmtTime(SLOT_CLOCK[i])}`)
      start = -1
    }
  }
  return ranges.join(' · ')
}

// Compact clock used in the summary grid cells (e.g. "9A", "1:30P", "11P").
function fmtShort(h: number): string {
  const wh = Math.floor(h)
  const mins = Math.round((h - wh) * 60)
  const pm = wh >= 12
  const h12 = wh === 0 ? 12 : wh > 12 ? wh - 12 : wh
  const s = pm ? 'P' : 'A'
  return mins === 0 ? `${h12}${s}` : `${h12}:${String(mins).padStart(2, '0')}${s}`
}

// Compact shift-range string for a grid cell, e.g. "9A–5P" or "9A–2P · 6P–9P".
function rangeStr(slots: boolean[]): string {
  const ranges: string[] = []
  let start = -1
  for (let i = 0; i <= slots.length; i++) {
    const on = i < slots.length && slots[i]
    if (on && start < 0) start = i
    else if (!on && start >= 0) {
      ranges.push(`${fmtShort(SLOT_CLOCK[start])}–${fmtShort(SLOT_CLOCK[i])}`)
      start = -1
    }
  }
  return ranges.join(' · ')
}

function initials(name: string): string {
  return name.split(' ').map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase()
}

function typeColors(t: EmploymentType): { bg: string; bdr: string; fg: string } {
  if (t === 'part') return { bg: '#d1fae5', bdr: '#6ee7b7', fg: '#059669' }
  return { bg: '#dbeafe', bdr: '#93c5fd', fg: '#1d4ed8' }
}

function weekColors(hours: number, cap: number): { bg: string; bdr: string; fg: string } {
  if (hours > cap) return { bg: '#fee2e2', bdr: '#fca5a5', fg: '#dc2626' }
  if (hours >= cap * 0.9) return { bg: '#d1fae5', bdr: '#6ee7b7', fg: '#059669' }
  return { bg: '#fef3c7', bdr: '#fde68a', fg: '#d97706' }
}

async function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ─── Shared style tokens ──────────────────────────────────────────────────
const T = {
  white:    '#ffffff',
  brand700: '#1d4ed8',  // blue header bg
  brand600: '#2563eb',
  brand500: '#3b5bd0',  // divider on blue header
  brand200: '#bfdbfe',  // muted text on dark bg
  brand100: '#dbeafe',
  purple600:'#7c3aed',  // shopper accent
  slate50:  '#f8fafc',
  slate100: '#f1f5f9',
  slate200: '#e2e8f0',
  slate400: '#94a3b8',
  slate500: '#64748b',
  slate700: '#334155',
  slate800: '#1e293b',
}

// ─── ALL-PEOPLE SUMMARY PDF ───────────────────────────────────────────────
// Compact person × day grid: one row per driver/shopper, one column per day,
// each cell shows just the shift range (or OFF). Drivers and shoppers are
// listed in separate sections. admin = with weekly-hours column; team = no
// hours. The detailed hour-by-hour view lives in the app itself.
const SA = StyleSheet.create({
  page:      { backgroundColor: T.white, paddingBottom: 28 },

  hdr:       { backgroundColor: T.brand700, paddingHorizontal: 22, paddingTop: 16, paddingBottom: 14 },
  hdrTitle:  { color: T.white, fontSize: 17, fontFamily: 'Helvetica-Bold' },
  hdrPeriod: { color: T.brand200, fontSize: 9, marginTop: 3 },
  hdrMeta:   { color: T.brand200, fontSize: 7.5, marginTop: 2 },
  hdrStats:  { flexDirection: 'row', gap: 16, marginTop: 9 },
  statBlk:   { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  statN:     { color: T.white, fontSize: 13, fontFamily: 'Helvetica-Bold' },
  statL:     { color: T.brand200, fontSize: 8 },

  body:      { paddingHorizontal: 18, paddingTop: 12 },

  weekBand:  { marginTop: 6, marginBottom: 2 },
  weekLbl:   { fontSize: 11, fontFamily: 'Helvetica-Bold', color: T.slate800 },

  secHead:   { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 11, marginBottom: 4 },
  secDot:    { width: 8, height: 8, borderRadius: 2 },
  secLbl:    { fontSize: 9.5, fontFamily: 'Helvetica-Bold', color: T.slate700 },
  secCount:  { fontSize: 8, color: T.slate400 },

  colHdr:    { flexDirection: 'row', backgroundColor: T.brand700, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  colName:   { width: 118, paddingVertical: 4, paddingHorizontal: 8 },
  colNameTxt:{ color: T.white, fontSize: 8, fontFamily: 'Helvetica-Bold' },
  colDay:    { flex: 1, paddingVertical: 3, paddingHorizontal: 2, alignItems: 'center',
                borderLeftWidth: 1, borderLeftColor: T.brand500 },
  colDayDow: { color: T.white, fontSize: 7.5, fontFamily: 'Helvetica-Bold' },
  colDayNum: { color: T.brand200, fontSize: 6.5, marginTop: 0.5 },
  colTot:    { width: 40, paddingVertical: 4, paddingHorizontal: 4, alignItems: 'flex-end',
                borderLeftWidth: 1, borderLeftColor: T.brand500 },
  colTotTxt: { color: T.white, fontSize: 7.5, fontFamily: 'Helvetica-Bold' },

  row:       { flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: T.slate100 },
  rowAlt:    { backgroundColor: T.slate50 },
  cName:     { width: 118, flexDirection: 'row', alignItems: 'center', gap: 4,
                paddingVertical: 3.5, paddingHorizontal: 8 },
  nameDot:   { width: 6, height: 6, borderRadius: 3 },
  nameTxt:   { flex: 1, fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: T.slate800 },
  cDay:      { flex: 1, paddingVertical: 3.5, paddingHorizontal: 2, alignItems: 'center',
                justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: T.slate100 },
  cDayTxt:   { fontSize: 7, color: T.slate700, textAlign: 'center' },
  cDayOff:   { fontSize: 6.5, color: T.slate400 },
  cTot:      { width: 40, paddingVertical: 3.5, paddingHorizontal: 4, alignItems: 'flex-end',
                justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: T.slate100 },
  cTotTxt:   { fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: T.slate700 },

  foot:      { position: 'absolute', bottom: 10, left: 18, right: 18,
                flexDirection: 'row', justifyContent: 'space-between' },
  footTxt:   { fontSize: 7, color: T.slate400 },
})

interface AllDriversDocProps {
  schedule: GeneratedDriverSchedule
  /** admin = show weekly-hours column; team = hide it */
  showHours: boolean
}

type DateInfo = GeneratedDriverSchedule['dates'][number]

function AllDriversDoc({ schedule, showHours }: AllDriversDocProps) {
  const period = `${format(parseISO(schedule.startDate), 'MMM d, yyyy')} – ${format(
    parseISO(schedule.endDate), 'MMM d, yyyy',
  )}`
  const weekLabels = [...new Set(schedule.dates.map((d) => d.weekLabel))]
  const multiWeek = weekLabels.length > 1

  const drivers = schedule.driverSchedules.filter((ds) => !ds.driver.isShopper)
  const shoppers = schedule.driverSchedules.filter((ds) => ds.driver.isShopper)
  const ftCount = drivers.filter((ds) => ds.driver.employmentType === 'full').length
  const ptCount = drivers.length - ftCount

  const renderGroup = (title: string, dotColor: string, people: DriverSchedule[], wl: string, days: DateInfo[]) => {
    if (people.length === 0) return null
    return (
      <View key={title}>
        <View style={SA.secHead} wrap={false}>
          <View style={[SA.secDot, { backgroundColor: dotColor }]} />
          <Text style={SA.secLbl}>{title}</Text>
          <Text style={SA.secCount}>· {people.length}</Text>
        </View>

        <View style={SA.colHdr} wrap={false}>
          <View style={SA.colName}><Text style={SA.colNameTxt}>Name</Text></View>
          {days.map((di) => {
            const d = parseISO(di.date)
            return (
              <View key={di.date} style={SA.colDay}>
                <Text style={SA.colDayDow}>{format(d, 'EEE')}</Text>
                <Text style={SA.colDayNum}>{format(d, 'M/d')}</Text>
              </View>
            )
          })}
          {showHours && <View style={SA.colTot}><Text style={SA.colTotTxt}>Total</Text></View>}
        </View>

        {people.map((ds, idx) => {
          const wh = ds.weeklyHours[wl] ?? 0
          return (
            <View key={ds.driver.id} style={idx % 2 === 1 ? [SA.row, SA.rowAlt] : SA.row} wrap={false}>
              <View style={SA.cName}>
                <View style={[SA.nameDot, { backgroundColor: ds.driver.color }]} />
                <Text style={SA.nameTxt}>{ds.driver.name}</Text>
              </View>
              {days.map((di) => {
                const entry = ds.days.find((d) => d.date === di.date)
                if (!entry || entry.isOff) {
                  return (
                    <View key={di.date} style={SA.cDay}>
                      <Text style={SA.cDayOff}>{entry ? 'OFF' : '–'}</Text>
                    </View>
                  )
                }
                return (
                  <View key={di.date} style={SA.cDay}>
                    <Text style={SA.cDayTxt}>{rangeStr(entry.slots)}</Text>
                  </View>
                )
              })}
              {showHours && (
                <View style={SA.cTot}>
                  <Text style={[SA.cTotTxt, { color: ds.driver.color }]}>{wh}h</Text>
                </View>
              )}
            </View>
          )
        })}
      </View>
    )
  }

  return (
    <Document>
      <Page size="A4" style={SA.page} orientation="landscape">
        <View style={SA.hdr}>
          <Text style={SA.hdrTitle}>Driver Schedule</Text>
          <Text style={SA.hdrPeriod}>{period}</Text>
          <Text style={SA.hdrMeta}>Work week Thu→Wed · each cell shows the shift range for that day</Text>
          <View style={SA.hdrStats}>
            <View style={SA.statBlk}>
              <Text style={SA.statN}>{drivers.length}</Text>
              <Text style={SA.statL}>drivers</Text>
            </View>
            {shoppers.length > 0 && (
              <View style={SA.statBlk}>
                <Text style={SA.statN}>{shoppers.length}</Text>
                <Text style={SA.statL}>shoppers</Text>
              </View>
            )}
            {showHours && (
              <>
                <View style={SA.statBlk}>
                  <Text style={SA.statN}>{ftCount}</Text>
                  <Text style={SA.statL}>full-time</Text>
                </View>
                <View style={SA.statBlk}>
                  <Text style={SA.statN}>{ptCount}</Text>
                  <Text style={SA.statL}>part-time</Text>
                </View>
              </>
            )}
          </View>
        </View>

        <View style={SA.body}>
          {weekLabels.map((wl) => {
            const days = schedule.dates.filter((d) => d.weekLabel === wl)
            return (
              <View key={wl}>
                {multiWeek && (
                  <View style={SA.weekBand} wrap={false}>
                    <Text style={SA.weekLbl}>{wl}</Text>
                  </View>
                )}
                {renderGroup('Drivers', T.brand600, drivers, wl, days)}
                {renderGroup('Shoppers', T.purple600, shoppers, wl, days)}
              </View>
            )
          })}
        </View>

        <View style={SA.foot} fixed>
          <Text style={SA.footTxt}>Driver Scheduler · {period}</Text>
          <Text style={SA.footTxt}
            render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  )
}

// ─── INDIVIDUAL PDF ───────────────────────────────────────────────────────
const SI = StyleSheet.create({
  page:      { backgroundColor: T.slate50 },

  hdr:       { backgroundColor: T.brand700, paddingHorizontal: 28, paddingVertical: 22,
                flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hdrL:      { flexDirection: 'row', alignItems: 'center' },
  avatar:    { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  avTxt:     { color: T.white, fontSize: 16, fontFamily: 'Helvetica-Bold' },
  hdrName:   { color: T.white, fontSize: 20, fontFamily: 'Helvetica-Bold' },
  hdrSub:    { color: T.brand200, fontSize: 9, marginTop: 3 },
  hdrLvl:    { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1,
                marginTop: 5, alignSelf: 'flex-start' },
  hdrLvlTxt: { fontSize: 8, fontFamily: 'Helvetica-Bold' },
  hdrR:      { alignItems: 'flex-end' },
  peakLbl:   { color: T.brand200, fontSize: 8 },
  peakH:     { color: T.white, fontSize: 22, fontFamily: 'Helvetica-Bold' },
  peakCap:   { color: T.brand200, fontSize: 7, marginTop: 1 },

  body:      { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 30 },
  wCard:     { backgroundColor: T.white, borderRadius: 6, borderWidth: 1, borderColor: T.slate200, marginBottom: 10 },
  wHead:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
                backgroundColor: T.slate100, paddingHorizontal: 14, paddingVertical: 9,
                borderBottomWidth: 1, borderBottomColor: T.slate200 },
  wLbl:      { fontSize: 10, fontFamily: 'Helvetica-Bold', color: T.slate800 },
  badge:     { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1 },
  badgeTxt:  { fontSize: 9, fontFamily: 'Helvetica-Bold' },

  dRow:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14,
                paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: T.slate100 },
  dLbl:      { width: 90, fontSize: 9, fontFamily: 'Helvetica-Bold', color: T.slate700 },
  barWrap:   { flex: 1, marginHorizontal: 8 },
  bar:       { flexDirection: 'row', height: 14 },
  cell:      { flex: 1, height: 14 },
  shiftTxt:  { fontSize: 7, color: T.slate400, marginTop: 2.5 },
  dRight:    { width: 48, alignItems: 'flex-end' },
  dHours:    { fontSize: 9, fontFamily: 'Helvetica-Bold' },
  dOff:      { fontSize: 9, color: T.slate400 },

  foot:      { position: 'absolute', bottom: 10, left: 28, right: 28,
                flexDirection: 'row', justifyContent: 'space-between' },
  footTxt:   { fontSize: 7, color: T.slate400 },
})

interface IndividualDocProps {
  ds: DriverSchedule
  schedule: GeneratedDriverSchedule
}

function IndividualDoc({ ds, schedule }: IndividualDocProps) {
  const { driver } = ds
  const cap = driver.employmentType === 'full' ? schedule.fullTimeCap : schedule.partTimeCap
  const peakH = Math.max(0, ...Object.values(ds.weeklyHours))
  const period = `${format(parseISO(schedule.startDate), 'MMM d, yyyy')} – ${format(
    parseISO(schedule.endDate), 'MMM d, yyyy',
  )}`
  const weekLabels = [...new Set(schedule.dates.map((d) => d.weekLabel))]
  const n = DRIVER_SLOTS.length
  const tc = typeColors(driver.employmentType)

  return (
    <Document>
      <Page size="A4" style={SI.page}>
        <View style={SI.hdr}>
          <View style={SI.hdrL}>
            <View style={[SI.avatar, { backgroundColor: driver.color }]}>
              <Text style={SI.avTxt}>{initials(driver.name)}</Text>
            </View>
            <View>
              <Text style={SI.hdrName}>{driver.name}</Text>
              <Text style={SI.hdrSub}>{period}</Text>
              <View style={[SI.hdrLvl, { backgroundColor: tc.bg, borderColor: tc.bdr }]}>
                <Text style={[SI.hdrLvlTxt, { color: tc.fg }]}>
                  {driver.employmentType === 'full' ? 'Full-time' : 'Part-time'}
                </Text>
              </View>
            </View>
          </View>
          <View style={SI.hdrR}>
            <Text style={SI.peakLbl}>PEAK WEEK</Text>
            <Text style={SI.peakH}>{peakH}h</Text>
            <Text style={SI.peakCap}>cap {cap}h</Text>
          </View>
        </View>

        <View style={SI.body}>
          {weekLabels.map((wl) => {
            const days = schedule.dates.filter((d) => d.weekLabel === wl)
            const wh = ds.weeklyHours[wl] ?? 0
            const wc = weekColors(wh, cap)
            return (
              <View key={wl} style={SI.wCard}>
                <View style={SI.wHead}>
                  <Text style={SI.wLbl}>{wl}</Text>
                  <View style={[SI.badge, { backgroundColor: wc.bg, borderColor: wc.bdr }]}>
                    <Text style={[SI.badgeTxt, { color: wc.fg }]}>{wh}h this week</Text>
                  </View>
                </View>

                {days.map((di) => {
                  const entry = ds.days.find((d) => d.date === di.date)
                  if (!entry) return null
                  return (
                    <View key={di.date} style={SI.dRow}>
                      <Text style={SI.dLbl}>{di.dayLabel}</Text>
                      <View style={SI.barWrap}>
                        <View style={SI.bar}>
                          {entry.slots.map((on, i) => (
                            <View key={i} style={[SI.cell, {
                              backgroundColor: on ? driver.color : T.slate100,
                              borderTopLeftRadius:     i === 0     ? 3 : 0,
                              borderBottomLeftRadius:  i === 0     ? 3 : 0,
                              borderTopRightRadius:    i === n - 1 ? 3 : 0,
                              borderBottomRightRadius: i === n - 1 ? 3 : 0,
                            }]} />
                          ))}
                        </View>
                        {!entry.isOff && <Text style={SI.shiftTxt}>{shiftStr(entry.slots)}</Text>}
                      </View>
                      <View style={SI.dRight}>
                        {entry.isOff
                          ? <Text style={SI.dOff}>OFF</Text>
                          : <Text style={[SI.dHours, { color: driver.color }]}>{entry.totalHours}h</Text>
                        }
                      </View>
                    </View>
                  )
                })}
              </View>
            )
          })}
        </View>

        <View style={SI.foot} fixed>
          <Text style={SI.footTxt}>Driver Scheduler · {driver.name}</Text>
          <Text style={SI.footTxt}
            render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  )
}

// ─── Public exports ───────────────────────────────────────────────────────
function periodFilename(schedule: GeneratedDriverSchedule): string {
  return `${format(parseISO(schedule.startDate), 'yyyy-MM-dd')}_${format(parseISO(schedule.endDate), 'yyyy-MM-dd')}`
}

export async function exportDriverAdminPDF(schedule: GeneratedDriverSchedule): Promise<void> {
  const blob = await pdf(<AllDriversDoc schedule={schedule} showHours={true} />).toBlob()
  await triggerDownload(blob, `drivers_admin_${periodFilename(schedule)}.pdf`)
}

export async function exportDriverTeamPDF(schedule: GeneratedDriverSchedule): Promise<void> {
  const blob = await pdf(<AllDriversDoc schedule={schedule} showHours={false} />).toBlob()
  await triggerDownload(blob, `drivers_team_${periodFilename(schedule)}.pdf`)
}

export async function exportDriverIndividualPDF(
  schedule: GeneratedDriverSchedule,
  driverId: string,
): Promise<void> {
  const ds = schedule.driverSchedules.find((d) => d.driver.id === driverId)
  if (!ds) return
  const blob = await pdf(<IndividualDoc ds={ds} schedule={schedule} />).toBlob()
  const safe = ds.driver.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()
  await triggerDownload(blob, `driver_${safe}_${periodFilename(schedule)}.pdf`)
}

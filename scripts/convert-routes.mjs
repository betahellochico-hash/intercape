import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDirectory = path.join(projectRoot, 'src', 'data')
const outputDirectory = path.join(dataDirectory, 'generated')
const workbookNames = [
  'intercape_trips_detailed.xlsx',
  'intercape_trips_part2.xlsx',
]
const requiredTripFields = [
  'query_origin',
  'query_destination',
  'query_date',
  'route_name',
  'departure_time',
  'arrival_time',
  'departure_date',
  'arrival_date',
]
const duplicateIdentityFields = [
  'query_origin',
  'query_destination',
  'query_date',
  'route_name',
  'departure_time',
  'departure_date',
  'departure_location',
  'arrival_location',
]
const identifierHeader = /(^|_)(id|route_id|trip_id|service_id|identifier)($|_)/
const coordinateHeader = /(^|_)(lat|lng|lon|latitude|longitude|coord|coords|coordinate|coordinates|geometry|geojson)($|_)/

function normalizeHeader(value, index) {
  const header = String(value ?? '').trim()
  if (!header) return `column_${index + 1}`
  return header
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || `column_${index + 1}`
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function dateFromParts(value) {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function normalizeValue(value, cell, isIdentifier) {
  if (isIdentifier) {
    if (cell?.w != null && String(cell.w).trim() !== '') return String(cell.w)
    if (value === null || value === undefined || value === '') return null
    return String(value)
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    if (cell?.w != null && String(cell.w).trim() !== '') return String(cell.w)
    return dateFromParts(value)
  }

  return value ?? null
}

function isBlank(value) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

function validDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false
  const text = String(value).trim()
  if (/^\d{8}$/.test(text)) {
    const year = Number(text.slice(0, 4))
    const month = Number(text.slice(4, 6))
    const day = Number(text.slice(6, 8))
    const date = new Date(year, month - 1, day)
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  }
  if (/^\d{1,2}\s+[A-Za-z]{3}\s+\d{4}$/.test(text)) return !Number.isNaN(Date.parse(text))
  return !Number.isNaN(Date.parse(text))
}

function duplicateKey(record) {
  return JSON.stringify(duplicateIdentityFields.map((field) => record[field] ?? null))
}

function sheetRows(sheet) {
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false,
  })
}

function convertWorkbook(fileName) {
  const filePath = path.join(dataDirectory, fileName)
  const workbook = XLSX.readFile(filePath, { cellDates: true, dense: false })
  const workbookSlug = fileName.replace(/\.xlsx$/i, '')
  const sheets = {}
  const sheetReports = []
  const validationCounts = new Map()
  const missingValuesByField = new Map()
  let totalRecords = 0
  let tripRecordsImported = 0
  let rejectedRecords = 0
  let exactDuplicateRows = 0
  let blankCellsPreserved = 0
  const tripRecords = []
  const tripRowValues = new Set()
  const tripIdentityRows = new Map()

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    const rows = sheetRows(sheet)
    if (rows.length === 0) {
      sheets[sheetName] = { headers: [], originalHeaders: [], records: [] }
      sheetReports.push({
        name: sheetName,
        worksheetRange: sheet['!ref'] ?? null,
        importedRecords: 0,
        columns: [],
      })
      continue
    }

    const originalHeaders = rows[0].map((value) => value ?? null)
    const headers = originalHeaders.map(normalizeHeader)
    if (new Set(headers).size !== headers.length) {
      throw new Error(`${fileName} / ${sheetName} has duplicate normalized column names: ${headers.join(', ')}`)
    }

    const records = []
    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex]
      if (!row.some((value) => !isBlank(value))) continue

      const record = {
        _recordId: `${workbookSlug}:${sheetName}:${rowIndex + 1}`,
        _source: { workbook: fileName, sheet: sheetName, excelRow: rowIndex + 1 },
      }
      const formulas = {}
      headers.forEach((header, columnIndex) => {
        const address = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })
        const cell = sheet[address]
        const value = normalizeValue(row[columnIndex] ?? null, cell, identifierHeader.test(header))
        record[header] = value
        if (isBlank(value)) blankCellsPreserved += 1
        if (cell?.f) formulas[header] = cell.f
      })
      if (Object.keys(formulas).length) record._formulas = formulas

      if (sheetName === 'Trips') {
        const rowErrors = []
        for (const field of requiredTripFields) {
          if (!headers.includes(field)) rowErrors.push(`Missing required column: ${field}`)
          else if (isBlank(record[field])) rowErrors.push(`Missing required value: ${field}`)
        }
        for (const field of ['query_date', 'departure_date', 'arrival_date']) {
          if (!isBlank(record[field]) && !validDate(record[field])) rowErrors.push(`Invalid ${field}`)
        }
        if (rowErrors.length) {
          record._validationErrors = rowErrors
          rejectedRecords += 1
          for (const error of rowErrors) validationCounts.set(error, (validationCounts.get(error) ?? 0) + 1)
        }

        headers.forEach((field) => {
          if (!isBlank(record[field])) return
          const existing = missingValuesByField.get(field) ?? { count: 0, sampleRecordIds: [] }
          existing.count += 1
          if (existing.sampleRecordIds.length < 5) existing.sampleRecordIds.push(record._recordId)
          missingValuesByField.set(field, existing)
        })

        const valueSignature = JSON.stringify(headers.map((field) => record[field]))
        if (tripRowValues.has(valueSignature)) exactDuplicateRows += 1
        tripRowValues.add(valueSignature)

        const identity = duplicateKey(record)
        const identityRows = tripIdentityRows.get(identity) ?? []
        identityRows.push(record)
        tripIdentityRows.set(identity, identityRows)
        tripRecords.push(record)
        tripRecordsImported += 1
      }

      records.push(record)
    }

    totalRecords += records.length
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null
    const worksheetDataRows = range ? range.e.r - range.s.r : 0
    sheets[sheetName] = { originalHeaders, headers, records }
    sheetReports.push({
      name: sheetName,
      worksheetRange: sheet['!ref'] ?? null,
      worksheetDataRows,
      importedRecords: records.length,
      blankRowsSkipped: Math.max(0, worksheetDataRows - records.length),
      columns: headers,
      coordinateColumns: headers.filter((header) => coordinateHeader.test(header)),
      identifierColumns: headers.filter((header) => identifierHeader.test(header)),
    })
  }

  const duplicateGroups = []
  for (const records of tripIdentityRows.values()) {
    if (records.length < 2) continue
    const differingFields = []
    const fields = Object.keys(records[0]).filter((field) => !field.startsWith('_'))
    for (const field of fields) {
      const values = new Set(records.map((record) => JSON.stringify(record[field] ?? null)))
      if (values.size > 1) differingFields.push(field)
    }
    duplicateGroups.push({
      recordIds: records.map((record) => record._recordId),
      excelRows: records.map((record) => record._source.excelRow),
      differingFields,
      query_origin: records[0].query_origin ?? null,
      query_destination: records[0].query_destination ?? null,
      query_date: records[0].query_date ?? null,
      departure_time: records[0].departure_time ?? null,
    })
  }

  const summarySheet = sheets.Summary
  const summaryChecks = []
  if (summarySheet) {
    const metricValue = (metric) => summarySheet.records.find((record) => record.metric === metric)?.value
    const comparisons = [
      ['Total trips captured', tripRecordsImported],
      ['Total trips', tripRecordsImported],
    ]
    for (const [metric, actual] of comparisons) {
      const published = metricValue(metric)
      if (published === undefined) continue
      const publishedNumber = Number(String(published).replace(/,/g, ''))
      summaryChecks.push({
        metric,
        summaryValue: published,
        tripRows: actual,
        matches: publishedNumber === actual,
      })
    }
  }

  return {
    output: {
      workbook: fileName,
      sheetNames: workbook.SheetNames,
      sheets,
    },
    tripRecords,
    report: {
      workbook: fileName,
      sheetNames: workbook.SheetNames,
      importedRecords: totalRecords,
      importedTripRecords: tripRecordsImported,
      sheets: sheetReports,
      routeIdentifierColumns: sheetReports.flatMap((sheet) => sheet.identifierColumns ?? []),
      coordinateColumns: sheetReports.flatMap((sheet) => sheet.coordinateColumns ?? []),
      rejectedRecords,
      retainedDespiteValidationErrors: rejectedRecords,
      validationErrors: Object.fromEntries(validationCounts),
      missingValuesByField: Object.fromEntries(missingValuesByField),
      blankCellsPreserved,
      exactDuplicateRows,
      possibleDuplicateTripIdentityGroups: duplicateGroups.length,
      possibleDuplicateTripRows: duplicateGroups.reduce((sum, group) => sum + group.recordIds.length - 1, 0),
      duplicateSamples: duplicateGroups.slice(0, 15),
      duplicateIdentityFields,
      summaryChecks,
    },
  }
}

function crossWorkbookDuplicates(converted) {
  const groups = new Map()
  for (const workbook of converted) {
    for (const record of workbook.tripRecords) {
      const key = duplicateKey(record)
      const group = groups.get(key) ?? []
      group.push(record._recordId)
      groups.set(key, group)
    }
  }
  const duplicates = []
  for (const [key, recordIds] of groups) {
    const workbooks = new Set(recordIds.map((id) => id.split(':')[0]))
    if (recordIds.length < 2 || workbooks.size < 2) continue
    duplicates.push({ identity: JSON.parse(key), recordIds })
  }
  return duplicates
}

await fs.mkdir(outputDirectory, { recursive: true })
const converted = workbookNames.map((workbookName) => convertWorkbook(workbookName))

for (const workbook of converted) {
  const slug = workbook.output.workbook.replace(/\.xlsx$/i, '')
  await fs.writeFile(
    path.join(outputDirectory, `${slug}.json`),
    JSON.stringify(workbook.output),
    'utf8',
  )
}

const workbookReports = converted.map((workbook) => workbook.report)
const crossFileDuplicates = crossWorkbookDuplicates(converted)
const coordinateColumns = [...new Set(workbookReports.flatMap((workbook) => workbook.coordinateColumns))]
const identifierColumns = [...new Set(workbookReports.flatMap((workbook) => workbook.routeIdentifierColumns))]

const report = {
  generatedAt: new Date().toISOString(),
  sourceFiles: workbookNames.map((fileName) => `src/data/${fileName}`),
  outputFiles: [
    ...workbookNames.map((fileName) => `src/data/generated/${fileName.replace(/\.xlsx$/i, '')}.json`),
    'src/data/generated/metadata.json',
  ],
  workbooks: workbookReports,
  crossWorkbookDuplicateIdentities: crossFileDuplicates.length,
  crossWorkbookDuplicateSamples: crossFileDuplicates.slice(0, 15),
  totals: {
    importedRecords: workbookReports.reduce((sum, workbook) => sum + workbook.importedRecords, 0),
    importedTripRecords: workbookReports.reduce((sum, workbook) => sum + workbook.importedTripRecords, 0),
    summaryRecords: workbookReports.reduce(
      (sum, workbook) => sum + (workbook.sheets.find((sheet) => sheet.name === 'Summary')?.importedRecords ?? 0),
      0,
    ),
    rejectedRecords: workbookReports.reduce((sum, workbook) => sum + workbook.rejectedRecords, 0),
    exactDuplicateRows: workbookReports.reduce((sum, workbook) => sum + workbook.exactDuplicateRows, 0),
    possibleDuplicateTripIdentityGroups: workbookReports.reduce(
      (sum, workbook) => sum + workbook.possibleDuplicateTripIdentityGroups,
      0,
    ),
    possibleDuplicateTripRows: workbookReports.reduce(
      (sum, workbook) => sum + workbook.possibleDuplicateTripRows,
      0,
    ),
    routeIdentifierColumns: identifierColumns,
    coordinateColumns,
  },
  relationships: [
    'Each workbook has a Trips sheet and a Summary sheet. Summary rows are workbook-level metrics, not child records, and they do not carry a route foreign key.',
    'Trip rows are kept inside the workbook JSON they came from. _recordId and _source locate the original workbook, sheet, and Excel row.',
    'No source route-identifier column was present, so none was invented. _recordId is a locator and is not written back to Excel.',
  ],
  notes: [
    'Every non-empty worksheet row is retained, including rows that fail validation.',
    'Validation failures are flagged with _validationErrors. They are counted as rejected for review and are still present in the JSON.',
    'Duplicate trip identities are reported and are not removed or merged.',
    'Empty strings, null cells, booleans, and text values are preserved. Identifier-like columns are forced to strings so long IDs cannot be rounded.',
    'Date-typed cells are written as the Excel display text when available, otherwise as a local calendar date. These workbooks store dates as text.',
    coordinateColumns.length
      ? `Coordinate columns found: ${coordinateColumns.join(', ')}. Values are copied without rounding.`
      : 'No latitude, longitude, geometry, or GeoJSON columns were present. No coordinate file was created and no coordinates were invented.',
    'Route attributes and the large trip table stay in the workbook JSON files. There is no separate geometry dataset to lazy-load.',
  ],
}

await fs.writeFile(
  path.join(outputDirectory, 'metadata.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
)

const verificationErrors = []
for (const workbook of converted) {
  const slug = workbook.output.workbook.replace(/\.xlsx$/i, '')
  const written = JSON.parse(await fs.readFile(path.join(outputDirectory, `${slug}.json`), 'utf8'))
  if (written.sheetNames.join('|') !== workbook.output.sheetNames.join('|')) {
    verificationErrors.push(`${slug}: sheet names changed while writing`)
  }
  for (const sheetName of workbook.output.sheetNames) {
    const expected = workbook.output.sheets[sheetName].records.length
    const actual = written.sheets[sheetName].records.length
    if (expected !== actual) verificationErrors.push(`${slug}/${sheetName}: wrote ${actual} of ${expected} records`)
    const ids = written.sheets[sheetName].records.map((record) => record._recordId)
    if (new Set(ids).size !== ids.length) verificationErrors.push(`${slug}/${sheetName}: duplicate _recordId values`)
  }
}

if (verificationErrors.length) {
  console.error(JSON.stringify({ verificationErrors, totals: report.totals }, null, 2))
  process.exitCode = 1
} else {
  console.log(JSON.stringify({ verified: true, totals: report.totals, summaryChecks: workbookReports.map((workbook) => ({
    workbook: workbook.workbook,
    trips: workbook.importedTripRecords,
    summaryChecks: workbook.summaryChecks,
    rejectedRecords: workbook.rejectedRecords,
    exactDuplicateRows: workbook.exactDuplicateRows,
    possibleDuplicateTripIdentityGroups: workbook.possibleDuplicateTripIdentityGroups,
  })) }, null, 2))
}

import fs from "node:fs/promises";
import { parse } from "yaml";
import type {
  EndpointShape,
  OpenAPISpec,
  ParameterObject,
  ReferenceObject,
} from "./types.js";

const API_BASE = "https://api.congress.gov/v3";
const RATE_LIMIT_DELAY = 100; // ms between requests

// Default values for common path parameters
const DEFAULT_PARAM_VALUES: Record<string, string | number> = {
  congress: 118,
  billType: "hr",
  billNumber: 1,
  lawType: "pub",
  lawNumber: 1,
  amendmentType: "hamdt",
  amendmentNumber: 1,
  bioguideId: "L000174", // Patrick Leahy - long-serving senator
  stateCode: "VA",
  district: 1,
  session: 1,
  voteNumber: 1,
  chamber: "house",
  committeeCode: "hsag00", // House Agriculture
  reportType: "hrpt",
  reportNumber: 1,
  jacketNumber: 48144,
  eventId: "115538",
  volumeNumber: 166,
  issueNumber: 1,
  year: 2022,
  month: 1,
  day: 1,
  communicationType: "ec",
  communicationNumber: 1,
  requirementNumber: 8070,
  nominationNumber: 1,
  ordinal: 1,
  treatyNumber: 1,
  treatySuffix: "A",
};

// Some parameters need string values specifically (for CRS reports, reportNumber is a string like "R47175")
// These override DEFAULT_PARAM_VALUES when matched by name
const STRING_PARAM_VALUES: Record<string, string> = {
  crsReportNumber: "R47175", // CRS report number format
};

// Path-specific parameter overrides for endpoints that need different test data
// These are checked against the path pattern and override defaults when matched
const PATH_SPECIFIC_OVERRIDES: Array<{
  pathPattern: RegExp;
  overrides: Record<string, string | number>;
}> = [
  // Senate communication endpoints need a senate committee
  {
    pathPattern: /\/committee\/.*\/senate-communication/,
    overrides: {
      chamber: "senate",
      committeeCode: "ssaf00", // Senate Armed Forces
    },
  },
  // Hearing detail endpoint - use a known valid hearing (118/house/53728)
  {
    pathPattern: /\/hearing\/\{congress\}\/\{chamber\}\/\{jacketNumber\}/,
    overrides: {
      congress: 118,
      chamber: "house",
      jacketNumber: 53728,
    },
  },
  // Treaty with suffix - use example from spec (treaty 13, suffix A)
  {
    pathPattern: /\/treaty\/\{congress\}\/\{treatyNumber\}\/\{treatySuffix\}/,
    overrides: {
      congress: 114,
      treatyNumber: 13,
      treatySuffix: "A",
    },
  },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolves a parameter reference to its actual definition
 */
function resolveParameter(
  param: ParameterObject | ReferenceObject,
  spec: OpenAPISpec,
): ParameterObject | null {
  if ("$ref" in param) {
    const refPath = param.$ref.replace("#/components/parameters/", "");
    return spec.components.parameters?.[refPath] ?? null;
  }
  return param;
}

/**
 * Gets parameter overrides for a specific path
 */
function getPathOverrides(path: string): Record<string, string | number> {
  for (const { pathPattern, overrides } of PATH_SPECIFIC_OVERRIDES) {
    if (pathPattern.test(path)) {
      return overrides;
    }
  }
  return {};
}

/**
 * Builds a sample URL path by substituting path parameters with example values
 */
function buildSamplePath(
  path: string,
  parameters: (ParameterObject | ReferenceObject)[],
  spec: OpenAPISpec,
): string | null {
  let result = path;
  const pathOverrides = getPathOverrides(path);

  for (const param of parameters) {
    const resolved = resolveParameter(param, spec);
    if (!resolved || resolved.in !== "path") continue;

    // Try to get a value: path-specific override, then example, then string overrides, then defaults
    let value: string | number | undefined = pathOverrides[resolved.name];

    if (value === undefined) {
      value = resolved.example as string | number | undefined;
    }

    if (value === undefined) {
      // Check string overrides first
      if (resolved.name in STRING_PARAM_VALUES) {
        value = STRING_PARAM_VALUES[resolved.name];
      } else {
        value = DEFAULT_PARAM_VALUES[resolved.name];
      }
    }

    if (value === undefined) {
      // Can't substitute this parameter
      console.warn(`  No value for path parameter: ${resolved.name}`);
      return null;
    }

    result = result.replace(`{${resolved.name}}`, String(value));
  }

  // Check if any unsubstituted parameters remain
  if (result.includes("{")) {
    const remaining = result.match(/\{[^}]+\}/g);
    console.warn(`  Unsubstituted parameters: ${remaining?.join(", ")}`);
    return null;
  }

  return result;
}

/**
 * Discovers the actual response shapes by hitting each endpoint
 */
export async function discoverShapes(
  specPath: string,
  apiKey: string,
): Promise<EndpointShape[]> {
  const specContent = await fs.readFile(specPath, "utf-8");
  const spec = parse(specContent) as OpenAPISpec;
  const results: EndpointShape[] = [];

  const paths = Object.entries(spec.paths);
  console.log(`Discovering shapes for ${paths.length} endpoints...`);

  for (const [path, pathItem] of paths) {
    if (!pathItem.get) continue;

    console.log(`Processing: ${path}`);

    const samplePath = buildSamplePath(
      path,
      pathItem.get.parameters ?? [],
      spec,
    );

    if (!samplePath) {
      console.log(`  Skipped: could not build sample path`);
      continue;
    }

    const url = `${API_BASE}${samplePath}?api_key=${apiKey}&limit=1&format=json`;

    try {
      const res = await fetch(url);

      if (!res.ok) {
        console.log(`  Failed: HTTP ${res.status}`);
        continue;
      }

      const json = (await res.json()) as Record<string, unknown>;
      const keys = Object.keys(json);

      // Find the resource key (not 'pagination' or 'request')
      const resourceKey = keys.find(
        (k) => k !== "pagination" && k !== "request",
      );

      if (!resourceKey) {
        console.log(
          `  Warning: No resource key found. Keys: ${keys.join(", ")}`,
        );
        continue;
      }

      const shape: EndpointShape = {
        path,
        resourceKey,
        hasPagination: "pagination" in json,
        isArray: Array.isArray(json[resourceKey]),
      };

      results.push(shape);
      console.log(
        `  Found: ${resourceKey} (array: ${shape.isArray}, pagination: ${shape.hasPagination})`,
      );
    } catch (error) {
      console.log(`  Error: ${error instanceof Error ? error.message : error}`);
    }

    // Rate limiting
    await sleep(RATE_LIMIT_DELAY);
  }

  console.log(`\nDiscovered ${results.length} endpoint shapes`);
  return results;
}

/**
 * Loads cached shapes from a file if it exists
 */
export async function loadCachedShapes(
  shapesPath: string,
): Promise<EndpointShape[] | null> {
  try {
    const content = await fs.readFile(shapesPath, "utf-8");
    return JSON.parse(content) as EndpointShape[];
  } catch {
    return null;
  }
}

/**
 * Saves discovered shapes to a cache file
 */
export async function saveShapes(
  shapes: EndpointShape[],
  shapesPath: string,
): Promise<void> {
  await fs.writeFile(shapesPath, JSON.stringify(shapes, null, 2));
}

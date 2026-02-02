import fs from "node:fs/promises";
import path from "node:path";
import { parse, stringify } from "yaml";
import { discoverShapes, loadCachedShapes, saveShapes } from "./discover.js";
import { transformSpec, getTransformationSummary } from "./transform.js";
import { validateTransformedSpec, formatValidationErrors } from "./validate.js";
import type { OpenAPISpec } from "./types.js";

// Configuration
const SPEC_PATH = path.resolve(
  import.meta.dirname,
  "../../Documentation/swagger.yaml",
);
const SHAPES_CACHE_PATH = path.resolve(import.meta.dirname, "../shapes.json");
const OUTPUT_PATH = path.resolve(
  import.meta.dirname,
  "../../Documentation/swagger.yaml",
);

async function main() {
  const args = process.argv.slice(2);
  const discoverOnly = args.includes("--discover-only");
  const transformOnly = args.includes("--transform-only");
  const validateOnly = args.includes("--validate-only");
  const skipValidation = args.includes("--skip-validation");
  const useCache = args.includes("--use-cache");

  // Get API key from environment
  const apiKey = process.env.CONGRESS_API_KEY;
  if (!apiKey && !transformOnly) {
    console.error("Error: CONGRESS_API_KEY environment variable is required");
    console.error("Get an API key at: https://api.congress.gov/sign-up/");
    process.exit(1);
  }

  console.log("Congress.gov OpenAPI Spec Fixer");
  console.log("================================\n");

  // Phase 1: Discover shapes
  let shapes;

  if (transformOnly || useCache) {
    console.log("Loading cached shapes...");
    shapes = await loadCachedShapes(SHAPES_CACHE_PATH);
    if (!shapes) {
      console.error("Error: No cached shapes found. Run discovery first.");
      process.exit(1);
    }
    console.log(`Loaded ${shapes.length} cached shapes\n`);
  } else {
    console.log("Phase 1: Discovering endpoint shapes...\n");
    shapes = await discoverShapes(SPEC_PATH, apiKey!);
    await saveShapes(shapes, SHAPES_CACHE_PATH);
    console.log(`\nSaved shapes to ${SHAPES_CACHE_PATH}\n`);
  }

  if (discoverOnly) {
    console.log("Discovery complete. Exiting.");
    return;
  }

  // Phase 2: Transform spec
  console.log("Phase 2: Transforming spec...\n");
  const specContent = await fs.readFile(SPEC_PATH, "utf-8");
  const spec = parse(specContent) as OpenAPISpec;
  const transformed = transformSpec(spec, shapes);

  const wrapperSchemas = getTransformationSummary(transformed);
  console.log(`\nCreated ${wrapperSchemas.length} wrapper schemas:`);
  wrapperSchemas.forEach((name) => console.log(`  - ${name}`));
  console.log();

  // Phase 3: Validate (optional)
  if (!skipValidation && !transformOnly) {
    if (validateOnly) {
      console.log("Phase 3: Validating transformed spec...\n");
    } else {
      console.log("Phase 3: Validating (sample of 10 endpoints)...\n");
    }

    const errors = await validateTransformedSpec(
      transformed,
      shapes,
      apiKey!,
      validateOnly ? shapes.length : 10,
    );

    console.log(`\n${formatValidationErrors(errors)}\n`);

    if (errors.length > 0) {
      console.error(`Validation found ${errors.length} error(s)`);
      // Don't exit - still write the file for inspection
    }
  }

  // Write output
  console.log(`Writing transformed spec to ${OUTPUT_PATH}...`);
  await fs.writeFile(OUTPUT_PATH, stringify(transformed));
  console.log("Done!");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});

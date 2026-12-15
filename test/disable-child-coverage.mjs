// Loaded through NODE_OPTIONS by the coverage gate only. Test-file processes
// (the runner marks them NODE_TEST_CONTEXT) drop NODE_V8_COVERAGE before they
// spawn the CLI, so grandchild coverage is not merged. Node's cross-process
// merge is what made the same suite report cli.mjs branches anywhere between
// 57% and 63% and count unexecuted branches as covered.
if (process.env.NODE_TEST_CONTEXT) delete process.env.NODE_V8_COVERAGE;

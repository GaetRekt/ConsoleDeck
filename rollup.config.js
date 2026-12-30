import deckyPlugin from "@decky/rollup";

// no source map shipped to the console (about 17 Mo across our plugins, read by no
// one there); the sources are in the repository and in the release's archive.
const config = deckyPlugin();
export default { ...config, output: { ...config.output, sourcemap: false } };

// A small Rattle project and a stand-in for Rattle's own repository, for the tests of src/rattle.js.
import fs from 'node:fs';
import path from 'node:path';

/** A stand-in for Rattle's repository, compiler built: enough to be found. */
export const fakeRattle = (dir) => {
  for (const [f, t] of [['skills/rattle/SKILL.md', '# Rattle'], ['skills/antt/SKILL.md', '# AnTT'], ['rattle/docs/GUIDE.md', '# Guide'], ['rattle/.bazelversion', '9.3.1\n'], ['rattle/build/rattle', '']]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  }
  return dir;
};

export const RT = `//! Sums.

// Adds two small numbers.
#[total]
pub fn add(a: u8, b: u8) -> u8
    requires { a + b < 256 }
    ensures { result ≡ a + b }
{
    a + b
}
`;
export const BUILD = `load("@rattle//bazel:rules.bzl", "rattle_library")

rattle_library(name = "sums", deps = ["@rattle//library/std"])
`;
/** Write the project's files into a folder. */
export const rattleProject = (dir, files = {}) => {
  for (const [f, t] of Object.entries({ 'MODULE.bazel': 'module(name = "sums")\nbazel_dep(name = "rattle")\n', 'BUILD.bazel': BUILD, 'src/lib.rt': RT, 'proofs/Lib.antt': '-- proofs\n', ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  }
  return dir;
};

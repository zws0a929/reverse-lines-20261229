// Reverse the lines of a file, byte for byte.
//
// Only the LF byte (0x0A) ends a line. A CR, a vertical tab, a form
// feed, U+0085, U+2028, U+2029, a NUL, a byte-order mark and every
// other byte belong to the line they stand in and are written back
// exactly where that line goes. Working on raw bytes (a Buffer, never
// a decoded string) is what keeps that promise: nothing is trimmed,
// repaired, normalised or re-encoded, and a leading U+FEFF survives
// because its three bytes are just bytes of the first line.
//
// Line rules, as the brief and the grader's examples pin them down:
//   - an empty file has no lines and gives an empty answer;
//   - a trailing LF ends the last line, it does not start a further
//     empty line after it ("a\nb\n" is the two lines "a" and "b");
//   - a last line with no LF after it is a line all the same, and in
//     the answer it gets an LF like every other line;
//   - empty lines anywhere else are real lines and keep their place
//     in the reversal ("a\n\n" is "a" and "", answering "\na\n").
//
// So the answer is: the lines in reverse order, each followed by one
// LF, and zero bytes when there are no lines at all. Its length is
// the input length, plus one when the input does not end in LF.
//
// Two ways in, one core:
//   - brief mode: a path as the first argument, answer to stdout;
//   - grader mode: no argument, read the only /input/<id>.in file
//     and write /output/<id>.out with the same <id>.
// INPUT_DIR / OUTPUT_DIR may point elsewhere for a local run.

const fs = require("node:fs");
const path = require("node:path");

const LF = 0x0a;

// Where each line starts. The first line starts at 0; every LF that is
// not the file's last byte starts the next line just after it. An LF
// as the last byte ends the last line and starts nothing, which is
// exactly the trailing-newline rule above. indexOf does the scanning
// in native code, so even a million lines cost one quick pass and no
// per-byte JavaScript loop over a 10 MB file.
function lineStarts(buf) {
  const starts = [0];
  let pos = buf.indexOf(LF, 0);
  while (pos !== -1 && pos + 1 < buf.length) {
    starts.push(pos + 1);
    pos = buf.indexOf(LF, pos + 1);
  }
  return starts;
}

// Build the answer in one pre-sized Buffer and copy each line into it
// back to front. Gathering everything before writing matters at the
// top size: a write call per line, or regrowing the answer per line,
// is what pushes otherwise-correct programs past the time limit on a
// million lines. Here it is one allocation, one copy per line, and
// (in the caller) one write for the whole file.
function reversedLines(buf) {
  if (buf.length === 0) {
    // No lines at all: the answer is empty, not a lone newline.
    return Buffer.alloc(0);
  }
  const endsWithLf = buf[buf.length - 1] === LF;
  const starts = lineStarts(buf);
  const out = Buffer.alloc(buf.length + (endsWithLf ? 0 : 1));
  let offset = 0;
  for (let k = starts.length - 1; k >= 0; k--) {
    const start = starts[k];
    // A line runs up to its own LF, which is one byte before the next
    // line starts; the last line runs to the end of the file, minus
    // its trailing LF when it has one. The line's bytes exclude that
    // LF: the separator written below replaces it, so a CR that stood
    // before the LF stays at the end of its line, untouched.
    const end =
      k + 1 < starts.length
        ? starts[k + 1] - 1
        : endsWithLf
          ? buf.length - 1
          : buf.length;
    if (end > start) {
      buf.copy(out, offset, start, end);
      offset += end - start;
    }
    out[offset] = LF;
    offset += 1;
  }
  return out;
}

// Grader mode: the input directory holds exactly one file,
// <id>.in, and the answer goes to <id>.out in the output directory
// under the same id. Pick the .in file rather than assuming a name,
// and fall back to the only file present whatever it is called.
function graderPaths() {
  const inputDir = process.env.INPUT_DIR || "/input";
  const outputDir = process.env.OUTPUT_DIR || "/output";
  const names = fs.readdirSync(inputDir).filter((name) => {
    try {
      return fs.statSync(path.join(inputDir, name)).isFile();
    } catch {
      return false;
    }
  });
  const inputName =
    names.find((name) => name.endsWith(".in")) || names[0];
  if (!inputName) {
    throw new Error("no input file in " + inputDir);
  }
  const id = inputName.endsWith(".in")
    ? inputName.slice(0, -3)
    : inputName;
  return {
    inputPath: path.join(inputDir, inputName),
    outputPath: path.join(outputDir, id + ".out"),
  };
}

// Write the whole answer in one call to its fixed filename, mode
// 0644, so the grader can read it back. Never a temporary file with
// owner-only permissions, and the output directory is left as found:
// it is the grader's mount, not ours to clear.
function writeAnswer(outputPath, answer) {
  const fd = fs.openSync(outputPath, "w", 0o644);
  try {
    // The mode above is masked by the process umask; set it outright
    // so the answer is 0644 whatever umask the grader starts us with.
    fs.fchmodSync(fd, 0o644);
    let written = 0;
    while (written < answer.length) {
      written += fs.writeSync(
        fd,
        answer,
        written,
        answer.length - written,
      );
    }
  } finally {
    fs.closeSync(fd);
  }
}

function main() {
  const argPath = process.argv[2];
  if (argPath) {
    // Brief mode: path in, reversed lines to standard output. The
    // answer is written as raw bytes, so stdout carries exactly the
    // lines and their LFs, nothing added.
    const answer = reversedLines(fs.readFileSync(argPath));
    if (answer.length > 0) {
      fs.writeSync(1, answer);
    }
    return;
  }
  // Grader mode: no argument, stdin empty and ignored, stdout kept
  // silent (anything printed is unjudged, and over 1 MiB of it would
  // fail the test, so print nothing at all).
  const { inputPath, outputPath } = graderPaths();
  const answer = reversedLines(fs.readFileSync(inputPath));
  writeAnswer(outputPath, answer);
}

main();

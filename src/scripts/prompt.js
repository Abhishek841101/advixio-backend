import readline from "readline";

/**
 * Server-only interactive prompts. Credentials are never read from env vars,
 * CLI arguments, stdin pipes, or files.
 */
export const requireInteractiveTerminal = () => {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      "Run this script directly on the server terminal (interactive TTY required)."
    );
  }
};

export const askText = (label) =>
  new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question(label, (answer) => {
      rl.close();
      resolve(answer.trim());
    });

    rl.on("SIGINT", () => {
      rl.close();
      reject(new Error("Cancelled."));
    });
  });

export const askHidden = (label) =>
  new Promise((resolve, reject) => {
    process.stdout.write(label);
    process.stdin.setRawMode(true);
    process.stdin.resume();

    let value = "";

    const cleanup = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeListener("data", onData);
    };

    const onData = (chunk) => {
      const text = chunk.toString("utf8");

      for (const char of text) {
        if (char === "\r" || char === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (char === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Cancelled."));
          return;
        }

        if (char === "\u007f" || char === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }

        if (char >= " ") {
          value += char;
          process.stdout.write("*");
        }
      }
    };

    process.stdin.on("data", onData);
  });

// Vite: import a text file's contents as a string (used for the credits screen).
declare module '*.md?raw' {
  const text: string;
  export default text;
}

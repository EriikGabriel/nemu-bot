import { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder } from "discord.js"

const examples = [
  { id: "python", label: "Python", file: "hello.py", run: "python hello.py", code: 'print("Hello, world!")' },
  { id: "javascript", label: "JavaScript", file: "hello.js", run: "node hello.js", code: 'console.log("Hello, world!");' },
  {
    id: "c",
    label: "C",
    file: "hello.c",
    run: "cc hello.c -o hello && ./hello",
    code: `#include <stdio.h>

int main(void) {
    puts("Hello, world!");
    return 0;
}`,
  },
  {
    id: "java",
    label: "Java",
    file: "Hello.java",
    run: "java Hello.java",
    code: `class Hello {
    public static void main(String[] args) {
        System.out.println("Hello, world!");
    }
}`,
  },
  {
    id: "go",
    label: "Go",
    file: "hello.go",
    run: "go run hello.go",
    code: `package main

import "fmt"

func main() {
    fmt.Println("Hello, world!")
}`,
  },
  {
    id: "rust",
    label: "Rust",
    file: "hello.rs",
    run: "rustc hello.rs -o hello && ./hello",
    code: `fn main() {
    println!("Hello, world!");
}`,
  },
  {
    id: "lua",
    label: "Lua",
    file: "hello.lua",
    run: "lua hello.lua",
    code: 'print("Hello, world!")',
    note: "Lua é usada como linguagem de script em jogos.",
  },
  {
    id: "elixir",
    label: "Elixir",
    file: "hello.exs",
    run: "elixir hello.exs",
    code: 'IO.puts("Hello, world!")',
    note: "Elixir roda na máquina virtual do Erlang.",
  },
  {
    id: "haskell",
    label: "Haskell",
    file: "hello.hs",
    run: "runghc hello.hs",
    code: `main :: IO ()
main = putStrLn "Hello, world!"`,
    note: "O tipo `IO ()` indica uma ação de entrada e saída sem valor de retorno.",
  },
  {
    id: "cobol",
    label: "COBOL",
    file: "hello.cob",
    run: "cobc -free -x hello.cob -o hello && ./hello",
    code: `identification division.
program-id. hello.
procedure division.
    display "Hello, world!"
    stop run.`,
    note: "O exemplo usa o formato livre do compilador GnuCOBOL.",
  },
  {
    id: "brainfuck",
    label: "Brainfuck",
    file: "hello.bf",
    run: "Abra hello.bf em um interpretador Brainfuck.",
    code: `++++++++[>+++++++++<-]>.>++++++++++[>++++++++++<-]>+.+++++++..+++.
>++++[>+++++++++++<-]>.------------.>+++++++++++[>+++++++++++<-]>--.
<<<<.+++.------.--------.>>>>>++++[>++++++++<-]>+.>++++++++++.`,
    note: "O comando `.` imprime o caractere correspondente ao valor da célula atual.",
  },
] as const

export const languageChoices = examples.map(({ id, label }) => ({ name: label, value: id }))

export function helloWorldMessage(userId: string, language: string | null) {
  const example = examples.find(({ id }) => id === language)
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`dev/hello-world/${userId}`)
    .setPlaceholder("Escolha uma linguagem")
    .addOptions(examples.map(({ id, label }) => ({ label, value: id, default: id === language })))

  const card = new EmbedBuilder()
    .setColor(0xfca620)
    .setTitle(example ? `Hello, world! em ${example.label}` : "Hello, world!")

  if (example) {
    card.setDescription(`\`\`\`${example.id}\n${example.code}\n\`\`\``)
    card.addFields(
      { name: "Arquivo", value: `\`${example.file}\`` },
      { name: "Como rodar", value: example.id === "brainfuck" ? example.run : `\`${example.run}\`` },
    )
    if ("note" in example) card.addFields({ name: "Sobre a linguagem", value: example.note })
  } else {
    card.setDescription("Escolha uma linguagem para ver o exemplo e as instruções para rodá-lo.")
  }

  return {
    embeds: [card],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  }
}

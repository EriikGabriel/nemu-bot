import { command } from "@commands/tempvoice/command.js";

export default command.group({
	name: "template",
	description: "Gerenciar os templates de canais temporários — Apenas administradores",
});

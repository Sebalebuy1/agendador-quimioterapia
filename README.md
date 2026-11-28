# Agendador de sillones de quimioterapia · prototipo funcional

Prototipo web de la tesis de Magíster (UAI) de Sebastián Lebuy, profesor guía Guido Lagos.

Agenda pacientes de quimioterapia con el modelo final de la tesis:

- agendamiento online basado en predicción de Pham et al. (2023), con un regresor XGBoost (estado F3) exportado a JavaScript;
- dos salas de INCANCER (7 y 12 sillones) agendadas como un bloque de 19 sillones, con personal de enfermería fijo en cada sala;
- servidor tripartito de Karakaya, Gul y Çelik (2023): sillón × personal de enfermería × carga de enfermería, con turnos AM y PM del personal en el motor y un calendario continuo de 08:00 a 16:00 (el paciente no elige turno);
- tres tipos de paciente con plazos GES de Chile: cuidados paliativos (prioritario, 5 días), tratamiento primario (30 días) y tratamiento adyuvante (20 días);
- agudeza 1 a 3 = el mayor nivel entre el cuidado de enfermería y la exposición del personal a drogas de la Tabla 1 de NIOSH (2024), con el Índice de Contacto Citotóxico semanal (MINSAL, 2016) como indicador;
- ventana de inicio de 7 días corridos tras el control y reasignación automática por toxicidad o control cancelado, con aviso a farmacia.

La agenda inicial se llena con pacientes simulados. Los pacientes nuevos se ingresan a mano. Cuando conviene, el sistema propone reacomodar sesiones futuras de otros pacientes a otro sillón del mismo día y turno.

Al hacer clic en una reserva del calendario se puede cambiar su hora, editar sus datos (duración, agudeza por cuidado, nombre), postergarla por toxicidad (reasignación automática), reagendar lo que queda del protocolo con el mismo motor o cancelarla.

Explicación del proyecto: https://sebalebuy1.github.io/agendamiento-radioterapia/

Sitio: https://sebalebuy1.github.io/agendador-quimioterapia/ · Todos los datos son simulados y se guardan solo en el navegador.

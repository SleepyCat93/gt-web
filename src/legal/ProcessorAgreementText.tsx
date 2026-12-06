import { APP_NAME, HOLDER, agreementHolder } from './holder';

/**
 * The data processing agreement (GDPR art. 28) between each trainer, who
 * controls their clients' data, and the holder, who processes it for them.
 * Trainers accept it inside the app; the server keeps the version and date.
 * Changing it means a new AGREEMENT_VERSION (and PROCESSOR_AGREEMENT_VERSION).
 */
export default function ProcessorAgreementText() {
  return (
    <>
      <p>
        <strong>Partes.</strong> El entrenador o entrenadora que acepta este acuerdo en {APP_NAME} (el <em>responsable</em>) y{' '}
        {agreementHolder()}, titular de {APP_NAME} (el <em>encargado</em>), con correo de contacto {HOLDER.email}. Se firma por
        medios electrónicos, como permite el artículo 28.9 del RGPD: {APP_NAME} guarda la versión aceptada y la fecha.
      </p>
      <ol>
        <li>
          <strong>Objeto.</strong> El encargado trata, por cuenta del responsable, los datos de los clientes que este atiende en{' '}
          {APP_NAME}, solo para prestarle la plataforma: guardarlos, mostrárselos a él y al cliente, hacer copias de seguridad,
          mantener el servicio y resolver incidencias.
        </li>
        <li>
          <strong>Duración.</strong> Mientras el responsable tenga cuenta de entrenador en {APP_NAME}.
        </li>
        <li>
          <strong>Datos y personas.</strong> Clientes mayores de 18 años asignados al responsable. Datos de cuenta y contacto
          (nombre, usuario, correo); datos de salud (peso, medidas, comidas, dietas, entrenamientos, actividad, sueño, estado de
          ánimo, ciclo menstrual, medicación, analíticas y fotos de progreso); y datos técnicos de acceso.
        </li>
        <li>
          <strong>Instrucciones.</strong> El encargado trata los datos solo siguiendo las instrucciones del responsable, que son
          las de este acuerdo y lo que el responsable hace en la app. No los usa para fines propios, no los vende ni los cede, salvo
          que una ley le obligue; en ese caso avisará antes al responsable si la ley lo permite. Si una instrucción le parece
          contraria a la normativa de protección de datos, lo dirá.
        </li>
        <li>
          <strong>Confidencialidad.</strong> Solo el titular accede técnicamente a los datos, y únicamente para mantener el servicio,
          con deber de confidencialidad que sigue después de terminar este acuerdo.
        </li>
        <li>
          <strong>Seguridad.</strong> Servidor en España; base de datos en un disco cifrado; copias de seguridad cifradas;
          conexiones cifradas; contraseñas guardadas cifradas; código por correo al entrar para entrenadores; administración
          accesible solo desde una red privada; y registros de intentos de acceso que se borran a los 30 días. Las fotos de
          progreso se guardan, por ahora, en otro disco del mismo servidor sin cifrar y con acceso solo del titular.
        </li>
        <li>
          <strong>Subencargados.</strong> El responsable autoriza a usar: Google (Gmail), solo para enviar correos de la app como
          los códigos de acceso, que trata la dirección de correo y el mensaje (Google se acoge al Marco de Privacidad de Datos
          UE-EE. UU.); Tailscale, que da la red privada y la dirección pública del servidor, por la que el tráfico va cifrado hasta
          el servidor sin que Tailscale pueda leerlo; y los servicios de notificaciones del navegador o del móvil (Google, Apple o
          Mozilla), que solo reciben un aviso genérico cifrado. Los subencargados tratan los datos con sus propias condiciones de
          protección de datos, con garantías equivalentes a las de este acuerdo, y el encargado responde ante el responsable de lo
          que hagan. El encargado avisará de cualquier cambio de subencargados para que el responsable pueda oponerse. Al buscar alimentos se consulta Open Food Facts
          y USDA solo con el código de barras, sin datos personales.
        </li>
        <li>
          <strong>Derechos de los clientes.</strong> La app permite a cada cliente descargar y borrar sus datos. Si un cliente
          escribe al encargado para ejercer otro derecho, este se lo pasará al responsable sin demora y le ayudará a atenderlo.
        </li>
        <li>
          <strong>Brechas de seguridad.</strong> El encargado avisará al responsable sin dilación indebida, y como máximo en 48 horas
          desde que la conozca, de cualquier brecha que afecte a sus clientes, con la información que necesite para notificarla a
          la autoridad y a los afectados si hace falta.
        </li>
        <li>
          <strong>Ayuda al responsable.</strong> El encargado le dará la información que tenga para cumplir sus obligaciones
          (seguridad, evaluaciones de impacto y consultas a la autoridad) y para demostrar que se cumple este acuerdo, incluidas
          inspecciones razonables con aviso previo.
        </li>
        <li>
          <strong>Al terminar.</strong> El encargado deja de dar acceso al responsable a los datos de sus clientes. El responsable
          elige si se le devuelven (una copia en formato abierto) o se suprimen. Los datos tratados solo por su cuenta se borran, y las copias de seguridad caducan en un
          máximo de 30 días. El cliente conserva su propia cuenta y sus datos si sigue usando {APP_NAME}.
        </li>
        <li>
          <strong>Obligaciones del responsable.</strong> Atender solo a clientes mayores de 18 años; no subir datos de personas
          que no hayan dado su consentimiento en la app; si no es dietista-nutricionista, proponer pautas solo para personas sanas
          y derivar a un profesional sanitario cuando haya una enfermedad; y llevar su propio registro de actividades de
          tratamiento. La app informa a cada cliente y le pide el consentimiento explícito en nombre del responsable.
        </li>
        <li>
          <strong>Ley aplicable.</strong> Reglamento (UE) 2016/679 (RGPD), Ley Orgánica 3/2018 y ley española.
        </li>
      </ol>
    </>
  );
}

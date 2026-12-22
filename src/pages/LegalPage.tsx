import { Link } from 'react-router-dom';
import { AGREEMENT_DATE, AGREEMENT_VERSION, APP_NAME, HOLDER, TERMS_DATE, TERMS_VERSION } from '../legal/holder';
import ProcessorAgreementText from '../legal/ProcessorAgreementText';
import { SERVER_SOURCE_URL, SOURCE_URL } from '../components/Footer';

export type LegalDoc = 'privacidad' | 'condiciones' | 'aviso-legal' | 'acuerdo-encargado';

const TITLES: Record<LegalDoc, string> = {
  privacidad: 'Política de privacidad',
  condiciones: 'Condiciones de uso',
  'aviso-legal': 'Aviso legal',
  'acuerdo-encargado': 'Acuerdo de encargado del tratamiento',
};

function Privacy() {
  return (
    <>
      <p>
        <strong>Quién trata tus datos.</strong> Tu entrenador o entrenadora es el responsable de tus datos: decide para qué se
        usan dentro del seguimiento que te ofrece. {APP_NAME} es la plataforma que usa para ese seguimiento; la gestiona{' '}
        {HOLDER.name}
        {HOLDER.id ? ` (${HOLDER.id})` : ''}, que actúa como encargado del tratamiento por cuenta de tu entrenador. Contacto de privacidad:{' '}
        {HOLDER.email}. El nombre y el correo de tu entrenador los tienes en Ajustes → Tus datos.
      </p>
      <p>
        <strong>Qué datos tratamos.</strong>
      </p>
      <ul>
        <li>Cuenta: nombre de usuario, correo, contraseña (guardada cifrada) y zona horaria.</li>
        <li>
          Passkeys (entrar con huella o cara), solo si creas una: la clave pública de la passkey, el nombre del dispositivo y las
          fechas de creación y último uso. Tu huella o tu cara las comprueba tu propio dispositivo y nunca llegan a {APP_NAME}: no
          tratamos datos biométricos.
        </li>
        <li>Perfil: fecha de nacimiento, sexo y altura, si los das.</li>
        <li>
          Datos de salud: peso, medidas corporales, comidas y alimentos, entrenamientos, pasos y minutos de cardio, sueño, cómo te
          encuentras cada día, ciclo menstrual, medicación y sus tomas, analíticas (incluidos los PDF que subas), fotos de
          progreso y los objetivos que te pone tu entrenador.
        </li>
        <li>
          Health Connect, solo si lo activas: la app lee (no escribe) tus pasos, peso, sueño y entrenamientos de los últimos 14
          días y los añade a tu cuenta.
        </li>
        <li>
          Datos técnicos: registros de acceso del servidor (IP, fecha y página pedida) y de los intentos de entrar, por seguridad.
          Los del servidor web tienen un espacio limitado y se sobrescriben solos al llenarlo (normalmente en pocos días) o al
          actualizar el servidor; los intentos de entrar se borran a los 30 días.
        </li>
      </ul>
      <p>
        <strong>Para qué.</strong> Solo para que tú y tu entrenador hagáis el seguimiento de tu alimentación y tu entrenamiento. No
        usamos tus datos para publicidad, no los vendemos y no hacemos perfiles automáticos con efectos sobre ti.
      </p>
      <p>
        <strong>Base legal.</strong> Tu consentimiento explícito para tratar datos de salud (artículo 9.2.a del RGPD). Puedes
        retirarlo cuando quieras borrando tu cuenta desde Ajustes. Retirarlo no afecta a lo tratado antes.
      </p>
      <p>
        <strong>Quién ve tus datos.</strong> Tu entrenador asignado, y el gestor del gimnasio solo para asignarte un entrenador. El
        titular de {APP_NAME} puede acceder técnicamente para mantener el servicio, con deber de confidencialidad. Nadie más.
      </p>
      <p>
        <strong>Dónde se guardan.</strong> En un servidor situado en España. Si tu entrenador está fuera de la Unión Europea, verá
        tus datos desde allí; al aceptar el consentimiento autorizas esa transferencia, sabiendo que ese país puede no ofrecer la
        misma protección que la UE (artículo 49.1.a del RGPD).
      </p>
      <p>
        <strong>Servicios externos.</strong> Al buscar un alimento por código de barras, el servidor consulta Open Food Facts y USDA
        FoodData Central enviando solo el código, nunca datos tuyos.
      </p>
      <p>
        <strong>Proveedores.</strong> Los correos de la app (como los códigos para entrar) se envían con Gmail, de Google, que ve tu
        dirección y el mensaje; Google se acoge al Marco de Privacidad de Datos UE-EE. UU. La dirección pública del servidor la da
        Tailscale, por la que todo va cifrado hasta el servidor sin que Tailscale pueda leerlo. Si activas los recordatorios, el
        servicio de notificaciones de tu navegador o móvil (Google, Apple o Mozilla) recibe solo un aviso genérico cifrado.
      </p>
      <p>
        <strong>Cuánto tiempo.</strong> Mientras tengas cuenta. Si la borras, tus datos se eliminan al momento del servidor y de las
        copias de seguridad cuando caduquen, en un máximo de 30 días. Si una cuenta lleva 12 meses sin actividad, podemos borrarla
        avisándote antes.
      </p>
      <p>
        <strong>Tus derechos.</strong> Acceder, rectificar, borrar, oponerte, limitar el tratamiento y llevarte tus datos. Puedes
        descargar tus datos y borrar tu cuenta desde Ajustes, o escribir a {HOLDER.email}. Si no estás conforme, puedes reclamar ante
        la Agencia Española de Protección de Datos (aepd.es).
      </p>
      <p>
        <strong>Edad.</strong> {APP_NAME} es solo para mayores de 18 años.
      </p>
      <p>
        <strong>Seguridad.</strong> Conexión cifrada, contraseñas cifradas y acceso de administración restringido. La base de
        datos está en un disco cifrado y las copias de seguridad se guardan cifradas. Las fotos de progreso están en otro disco
        del mismo servidor, sin cifrar por ahora, al que solo accede el titular. Si hubiera una brecha que afecte a tus datos, te avisaremos como marca la ley.
      </p>
      <p>
        <strong>Cambios.</strong> Si cambia esta política te lo diremos en la app y, si afecta al consentimiento, te lo pediremos de
        nuevo.
      </p>
    </>
  );
}

function Terms() {
  return (
    <ol>
      <li>
        <strong>Qué es {APP_NAME}.</strong> Una plataforma gratuita para que entrenadores independientes hagan el seguimiento de sus
        clientes: diario de comidas, dietas asignadas, rutinas, peso, medidas, actividad e informes. La gestiona {HOLDER.name} (
        {HOLDER.email}).
      </li>
      <li>
        <strong>Quién puede usarla.</strong> Mayores de 18 años con una cuenta creada por el gestor del gimnasio. La cuenta es
        personal: no compartas tu contraseña.
      </li>
      <li>
        <strong>No es consejo médico.</strong> {APP_NAME} sirve para registrar y seguir datos; no diagnostica, no trata enfermedades y
        no sustituye a un médico ni a un dietista-nutricionista. Si tienes una enfermedad, estás embarazada, tomas medicación o
        tienes un trastorno de la conducta alimentaria, consulta a un profesional sanitario antes de seguir una dieta o un plan de
        entrenamiento.
      </li>
      <li>
        <strong>Los entrenadores.</strong> Cada entrenador trabaja por su cuenta y es el único responsable de sus planes, dietas y
        consejos. Los entrenadores sin titulación de dietista-nutricionista solo pueden proponer pautas para personas sanas con
        objetivos de rendimiento o composición corporal, y deben derivar a un profesional sanitario cuando haya una enfermedad.{' '}
        {APP_NAME} no supervisa sus consejos.
      </li>
      <li>
        <strong>Uso aceptable.</strong> No intentes acceder a datos de otras personas, atacar el servicio ni usarlo para algo
        ilegal. Podemos suspender una cuenta que lo haga.
      </li>
      <li>
        <strong>Alimentos y ejercicios.</strong> Los datos de alimentos vienen de Open Food Facts (ODbL), USDA FoodData Central
        (dominio público) y los propios usuarios, y los ejercicios de wger (CC-BY-SA 4.0). Pueden tener errores: compruébalos con la
        etiqueta del producto.
      </li>
      <li>
        <strong>Software libre.</strong> {APP_NAME} está basado en wger y su código se publica con la licencia AGPL-3.0 (
        <a href={SOURCE_URL}>web</a>, <a href={SERVER_SOURCE_URL}>servidor</a>). Se ofrece «tal cual», sin garantía de ningún tipo.
      </li>
      <li>
        <strong>Disponibilidad.</strong> Es un servicio gratuito en fase piloto: puede tener cortes, cambios o terminar. Si se
        cierra, avisaremos con al menos 30 días para que puedas descargar tus datos.
      </li>
      <li>
        <strong>Baja.</strong> Puedes borrar tu cuenta cuando quieras desde Ajustes.
      </li>
      <li>
        <strong>Responsabilidad.</strong> En la medida que permita la ley, el titular no responde de los daños derivados de los
        consejos de los entrenadores ni de errores en los datos de alimentos.
      </li>
      <li>
        <strong>Ley aplicable.</strong> Ley española. Si eres consumidor, conservas los derechos que te dé la ley de tu país de
        residencia.
      </li>
    </ol>
  );
}

function Notice() {
  return (
    <>
      <p>
        <strong>Titular:</strong> {HOLDER.name}
        {HOLDER.id ? `, ${HOLDER.id}` : ''}. <strong>Contacto:</strong> {HOLDER.email}.{' '}
        <strong>Sitio:</strong> {HOLDER.site}.
      </p>
      <p>
        {APP_NAME} es un servicio gratuito, sin publicidad, basado en el software libre wger (AGPL-3.0). Código fuente:{' '}
        <a href={SOURCE_URL}>web</a> y <a href={SERVER_SOURCE_URL}>servidor</a>.
      </p>
      <p>
        <strong>Cookies:</strong> este sitio no usa cookies de análisis ni de publicidad. Solo guarda en tu navegador la sesión
        iniciada, necesaria para que funcione.
      </p>
      <p>
        <strong>Sin señal:</strong> para que puedas entrenar y apuntar comidas sin cobertura, la app guarda en tu móvil (o en tu
        navegador) una copia de tu rutina, las imágenes de sus ejercicios, tus series, tus dietas, tu diario de comidas y tus
        check-in diarios, y lo que apuntes sin señal hasta enviarlo. No guarda medicación, analíticas, medidas ni las imágenes de
        tus fotos de progreso (solo su lista). Todo se borra al cerrar la sesión. Si
        usas la web en un ordenador compartido, cierra la sesión al terminar.
      </p>
      <p>
        <strong>Créditos:</strong> alimentos de Open Food Facts (ODbL) y USDA FoodData Central (dominio público); ejercicios de
        wger.de (CC-BY-SA 4.0).
      </p>
    </>
  );
}

/** Public legal texts: readable without signing in (they are linked from the login and the app stores). */
export default function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <article className="legal">
      <p className="small">
        <Link to="/">‹ Volver</Link>
      </p>
      <h1>{TITLES[doc]}</h1>
      <p className="muted small">
        {doc === 'acuerdo-encargado' ? `Versión ${AGREEMENT_VERSION}, ${AGREEMENT_DATE}.` : `Versión ${TERMS_VERSION}, ${TERMS_DATE}.`}
      </p>
      {doc === 'privacidad' && <Privacy />}
      {doc === 'condiciones' && <Terms />}
      {doc === 'aviso-legal' && <Notice />}
      {doc === 'acuerdo-encargado' && <ProcessorAgreementText />}
    </article>
  );
}

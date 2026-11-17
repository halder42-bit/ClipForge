import unittest
from editing_tools import local_recipe
from editing import style

class RealSkillImportTests(unittest.TestCase):
    def test_markdown_values_from_user_recipe_do_not_fail_enum_validation(self):
        recipe="""- **Formato:** Original · hasta 1920 px
- **Encuadre:** Conservar todo, con bandas negras.
- **Subtítulos:** Animados · pop
- **Posición:** Abajo
- **Color de texto:** #ffffff
- **Normalizar volumen:** No
- Se preservan los logos existentes y no se insertan marcas inventadas.
- Eliminación inteligente de silencios, claridad de voz y sincronía.
"""
        result=local_recipe(recipe,style)
        self.assertEqual(result['settings']['aspect'],'original')
        self.assertEqual(result['settings']['fit'],'contain')
        self.assertEqual(result['settings']['caption'],'pop')
        self.assertFalse(result['settings']['normalize'])
        self.assertTrue(result['unsupported'])

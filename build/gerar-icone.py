from PIL import Image, ImageDraw

TAM = 256
img = Image.new("RGBA", (TAM, TAM), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# fundo arredondado azul-escuro
d.rounded_rectangle([8, 8, TAM - 8, TAM - 8], radius=56, fill=(18, 22, 29, 255),
                    outline=(79, 140, 255, 255), width=8)

# tela de trás
d.rounded_rectangle([52, 62, 204, 146], radius=14, outline=(124, 245, 196, 255), width=10)
# tela da frente
d.rounded_rectangle([84, 112, 224, 196], radius=14, fill=(18, 22, 29, 255),
                    outline=(232, 240, 252, 255), width=10)
# seta de espelhamento
d.line([104, 168, 176, 168], fill=(79, 140, 255, 255), width=10)
d.polygon([(176, 168), (158, 156), (158, 180)], fill=(79, 140, 255, 255))

img.save("build/icone.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
img.save("build/icone.png")
print("ícone gerado")